import { test } from 'node:test';
import assert from 'node:assert/strict';
import { liveDatabase, liveOptions } from './live-database.mjs';
import { addToCart, checkout, fakeGateway, mailbox, password, razorpayEnv, startShop, until } from './http-client.mjs';
import { totp } from '../dist/auth/mfa.js';

const codeIn = message => /^\d{6}$/m.exec(message.text)[0];
const adminCodeIn = message => /^[A-Z0-9]{4}-[A-Z0-9]{4}-[A-Z0-9]{4}$/m.exec(message.text)[0];
const other = code => String((Number(code) + 1) % 1000000).padStart(6, '0');
const next = password + 'x9';
const rewind = (db, ms) => db.collection('oneTimeCodes').updateMany({}, [{ $set: { sentAt: { $subtract: ['$sentAt', ms] }, expires: { $subtract: ['$expires', ms] } } }]);

test('email confirmation gates purchases, and codes are single use, short lived and limited', liveOptions, async t => {
  const { env, connection } = await liveDatabase(t), mail = mailbox(), shop = await startShop(t, { ...env, ...razorpayEnv() }, connection, { mail, gateway: fakeGateway().connect }), { db } = shop;
  await shop.product('board');
  const request = shop.client(), email = 'asha@example.test'; await request.start();
  assert.equal((await request('/auth/register', 'POST', { name: 'Asha Rao', email, password })).data.user.emailVerified, false);
  const first = codeIn(await until(() => mail.to(email)[0], 'the first code'));
  assert.equal(await db.collection('oneTimeCodes').countDocuments({ $or: [{ code: first }, { digest: first }] }), 0, 'only a digest is stored');
  assert(!JSON.stringify(await db.collection('mailOutbox').find().toArray()).includes(first));
  await request.login(email);

  assert.equal((await addToCart(request, 'board')).status, 200, 'browsing and the cart stay open');
  const blocked = await checkout(request);
  assert.equal(blocked.status, 403); assert.match(blocked.data.error, /Confirm your email/);
  assert.deepEqual(await shop.stock('board'), [5, 0], 'nothing was reserved');

  const again = await request('/auth/verify-email/send', 'POST', {});
  assert.equal(again.status, 429); assert(Number(again.retryAfter) > 0);
  assert.equal((await request('/auth/verify-email', 'POST', { code: other(first) })).status, 400);
  await rewind(db, 61000);
  assert.equal((await request('/auth/verify-email/send', 'POST', {})).status, 202);
  const second = codeIn(await until(() => mail.to(email)[1], 'the second code'));
  if (first !== second) assert.equal((await request('/auth/verify-email', 'POST', { code: first })).status, 400, 'a new code replaces the old one');
  await rewind(db, 601000);
  assert.equal((await request('/auth/verify-email', 'POST', { code: second })).status, 400, 'expired');

  await request('/auth/verify-email/send', 'POST', {});
  const third = codeIn(await until(() => mail.to(email)[2], 'the third code'));
  for (let i = 0; i < 5; i++) assert.equal((await request('/auth/verify-email', 'POST', { code: other(third) })).status, 400);
  assert.equal((await request('/auth/verify-email', 'POST', { code: third })).status, 400, 'five wrong guesses end the code');

  await rewind(db, 61000); await request('/auth/verify-email/send', 'POST', {});
  const fourth = codeIn(await until(() => mail.to(email)[3], 'the fourth code'));
  const race = await Promise.all([1, 2, 3].map(() => request('/auth/verify-email', 'POST', { code: fourth })));
  assert(race.some(result => result.status === 200));
  assert.equal((await request('/auth/me')).data.user.emailVerified, true);
  assert.equal((await checkout(request)).status, 201);

  await db.collection('users').updateOne({ email }, { $set: { emailVerified: false } });
  await db.collection('oneTimeCodes').updateMany({}, { $set: { sends: 10, sentAt: new Date(0) } });
  assert.equal((await request('/auth/verify-email/send', 'POST', {})).status, 429, 'daily limit');
});

test('customers reset a forgotten password by email without revealing who has an account', liveOptions, async t => {
  const { env, connection } = await liveDatabase(t), mail = mailbox(), shop = await startShop(t, env, connection, { mail }), { db } = shop;
  const buyer = await shop.customer('buyer', { verified: false }), suspended = await shop.customer('suspended'), owner = await shop.admin();
  await db.collection('users').updateOne({ email: suspended.email }, { $set: { isActive: false } });
  const guest = shop.client(); await guest.start();
  const answers = [];
  for (const email of [buyer.email, 'nobody@example.test', suspended.email, owner.email]) answers.push(await guest('/auth/forgot-password', 'POST', { email }));
  for (const answer of answers) assert.deepEqual(answer, answers[0]);
  assert.equal(answers[0].status, 202);
  const code = codeIn(await until(() => mail.to(buyer.email)[0], 'the reset code'));
  assert.deepEqual([...new Set(mail.sent.map(message => message.to))], [buyer.email], 'administrators and suspended accounts get nothing here');

  const reset = (email, value, newPassword = next) => guest('/auth/reset-password', 'POST', { email, code: value, newPassword });
  const wrong = await reset(buyer.email, other(code)), unknown = await reset('nobody@example.test', code);
  assert.deepEqual([wrong.status, wrong.data], [400, unknown.data]); assert.equal(unknown.status, 400);
  assert.equal((await reset(buyer.email, code, 'short')).status, 400);
  assert.equal((await reset(owner.email, code)).status, 400);
  assert.equal((await reset(buyer.email, code)).status, 204);
  assert.equal((await reset(buyer.email, code, next + 'z')).status, 400, 'single use');
  assert.equal((await buyer('/auth/me')).status, 401, 'open sessions end');
  assert.equal((await shop.client().login(buyer.email)).status, 401);
  const back = await shop.client().login(buyer.email, next);
  assert.equal(back.status, 200); assert.equal(back.data.user.emailVerified, true, 'the emailed code proves the address');
  await until(() => mail.to(buyer.email).some(message => /was changed/.test(message.subject)), 'the change notice');

  const attacker = shop.client('198.51.100.9'), results = []; await attacker.start();
  for (let i = 0; i < 12; i++) results.push((await attacker('/auth/forgot-password', 'POST', { email: `u${i}@example.test` })).status);
  assert.deepEqual(results.slice(-2), [429, 429]);
});

test('administrator recovery needs the emailed code and the second factor', liveOptions, async t => {
  const { env, connection } = await liveDatabase(t), mail = mailbox();
  const shop = await startShop(t, { ...env, ADMIN_NOTIFICATION_EMAILS: ['alerts@example.test'] }, connection, { mail }), { db } = shop;
  const owner = await shop.admin(), buyer = await shop.customer('buyer'), guest = shop.client(); await guest.start();
  const begin = email => guest('/auth/admin-recovery/start', 'POST', { email });
  const complete = (request, code, secondFactor, extra = {}) => request('/auth/admin-recovery/complete', 'POST', { email: owner.email, code, secondFactor, newPassword: next, ...extra });

  // Without two-step verification there is only one factor left, so the website refuses.
  await begin(owner.email);
  const refusal = await until(() => mail.to(owner.email)[0], 'the refusal');
  assert.doesNotMatch(refusal.text, /[A-Z0-9]{4}-[A-Z0-9]{4}-/);

  const { data: setup } = await owner('/auth/mfa/setup', 'POST', { password });
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
  const secret = Buffer.from([...setup.secret].map(c => alphabet.indexOf(c).toString(2).padStart(5, '0')).join('').match(/.{8}/g).map(bits => parseInt(bits, 2)));
  const { data: enabled } = await owner('/auth/mfa/enable', 'POST', { code: totp(secret, Math.floor(Date.now() / 30000)) });
  await rewind(db, 61000); mail.clear();
  const answers = [];
  for (const email of [owner.email, buyer.email, 'nobody@example.test']) answers.push(await begin(email));
  for (const answer of answers) assert.deepEqual(answer, answers[0]);
  const code = adminCodeIn(await until(() => mail.to(owner.email)[0], 'the recovery code'));
  assert.equal(mail.sent.length, 1);

  const other = shop.client(); await other.start();
  const failures = [await complete(guest, 'AAAA-BBBB-CCCC', enabled.recoveryCodes[0]), await complete(guest, code, '0000000000')];
  for (const failure of failures) assert.deepEqual([failure.status, failure.data], [400, failures[0].data], 'no hint about which part was wrong');
  assert.equal((await complete(guest, code, enabled.recoveryCodes[0], { newPassword: 'elevenchars' })).status, 400);
  assert.equal((await guest('/auth/reset-password', 'POST', { email: owner.email, code: '123456', newPassword: next })).status, 400, 'the customer flow never applies');
  assert.equal((await owner('/auth/me')).status, 200);
  assert.equal((await complete(other, code.toLowerCase(), enabled.recoveryCodes[0])).status, 204);
  assert.equal((await complete(other, code, enabled.recoveryCodes[1])).status, 400, 'single use');
  assert.equal((await owner('/auth/me')).status, 401);
  assert.equal((await shop.client().login(owner.email)).status, 401);
  const signIn = await shop.client().login(owner.email, next);
  assert.equal(signIn.status, 403); assert.equal(signIn.data.mfa, true, 'the second factor stays on');
  assert.equal(await db.collection('adminSecurityAudit').countDocuments({ targetId: owner.id, action: 'password_recovery' }), 1);
  await until(() => mail.to('alerts@example.test').length === 1, 'the security notice');

  const attacker = shop.client('198.51.100.20'), results = []; await attacker.start();
  for (let i = 0; i < 6; i++) results.push((await attacker('/auth/admin-recovery/start', 'POST', { email: owner.email })).status);
  assert.equal(results.at(-1), 429);
});

test('without a mail provider accounts still work and nothing pretends to send', liveOptions, async t => {
  const { env, connection } = await liveDatabase(t), shop = await startShop(t, env, connection), request = shop.client(); await request.start();
  assert.equal((await request('/auth/register', 'POST', { name: 'Asha Rao', email: 'asha@example.test', password })).status, 201);
  assert.equal((await request.login('asha@example.test')).status, 200);
  assert.equal((await request('/auth/verify-email/send', 'POST', {})).status, 503);
  assert.equal((await request('/auth/forgot-password', 'POST', { email: 'asha@example.test' })).status, 503);
});
