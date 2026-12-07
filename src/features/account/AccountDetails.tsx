import React, { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from './useAuth';
import { errorMessage, FieldErrors, validatePassword } from '../../services/account/validation';
import { AccountField, buttonClass, FormMessage, panelClass } from './AccountUi';
import { accountConfig } from '../../config/account';
import { AccountAddresses } from './AccountAddresses';
import { AccountCards } from './AccountCards';

export const AccountDetails: React.FC = () => {
  const auth = useAuth();
  const navigate = useNavigate();
  const [name, setName] = useState(auth.user?.name ?? '');
  const [profileBusy, setProfileBusy] = useState(false);
  const [profileMessage, setProfileMessage] = useState({ error: '', success: '' });
  const profileLock = useRef(false);
  useEffect(() => { setName(auth.user?.name ?? ''); }, [auth.user?.id, auth.user?.name]);
  const saveProfile = async (event: React.FormEvent) => {
    event.preventDefault();
    if (profileLock.current) return;
    profileLock.current = true; setProfileBusy(true); setProfileMessage({ error: '', success: '' });
    try {
      await auth.updateProfile(name);
      setProfileMessage({error:'',success:'Profile updated.'});
    } catch (failure) { setProfileMessage({error:errorMessage(failure),success:''}); }
    finally { profileLock.current = false; setProfileBusy(false); }
  };
  const [passwords, setPasswords] = useState({ currentPassword: '', newPassword: '', confirmPassword: '' });
  const [passwordErrors, setPasswordErrors] = useState<FieldErrors>({});
  const [passwordBusy, setPasswordBusy] = useState(false);
  const [passwordMessage, setPasswordMessage] = useState({ error: '', success: '' });
  const changePassword = async (event: React.FormEvent) => {
    event.preventDefault(); const next = validatePassword(passwords); setPasswordErrors(next); setPasswordMessage({ error: '', success: '' });
    if (Object.keys(next).length) return;
    setPasswordBusy(true);
    try { await auth.changePassword(passwords); setPasswords({ currentPassword: '', newPassword: '', confirmPassword: '' }); navigate('/login', { replace: true, state: { passwordChanged: true } }); }
    catch (failure) { setPasswordMessage({ error: errorMessage(failure), success: '' }); }
    finally { setPasswordBusy(false); }
  };
  return <div className="space-y-5"><h1 className="text-2xl font-bold">Account details</h1>
    <section className={panelClass}><h2 className="mb-4 text-base font-semibold">Profile</h2><form onSubmit={saveProfile} className="space-y-4"><AccountField label="Full name" required minLength={2} maxLength={80} value={name} onChange={setName}/><p>Email address · {auth.user?.email}</p><FormMessage {...profileMessage}/><button className={buttonClass} type="submit" disabled={profileBusy || auth.busy || name.trim() === auth.user?.name}>{profileBusy ? 'Saving…' : 'Save profile'}</button></form></section>
    {accountConfig.SHOW_ADDRESSES && <AccountAddresses embedded />}
    {accountConfig.SHOW_CARD_DETAILS && <AccountCards />}
    <section className={panelClass}><h2 className="mb-4 text-base font-semibold">Change password</h2><form noValidate onSubmit={changePassword} className="space-y-4">
      <AccountField label="Current password" name="currentPassword" required type="password" autoComplete="current-password" value={passwords.currentPassword} onChange={currentPassword => setPasswords(current => ({ ...current, currentPassword }))} error={passwordErrors.currentPassword} />
      <div className="grid gap-4 sm:grid-cols-2"><AccountField label="New password" name="newPassword" required type="password" autoComplete="new-password" value={passwords.newPassword} onChange={newPassword => setPasswords(current => ({ ...current, newPassword }))} error={passwordErrors.newPassword} /><AccountField label="Confirm new password" name="confirmPassword" required type="password" autoComplete="new-password" value={passwords.confirmPassword} onChange={confirmPassword => setPasswords(current => ({ ...current, confirmPassword }))} error={passwordErrors.confirmPassword} /></div>
      <FormMessage {...passwordMessage} /><button type="submit" disabled={passwordBusy || auth.busy} className={buttonClass}>{passwordBusy ? 'Changing password…' : 'Change password'}</button>
    </form></section>
  </div>;
};
