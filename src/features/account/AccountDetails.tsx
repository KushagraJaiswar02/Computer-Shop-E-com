import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { KeyRound, Mail, UserRound } from 'lucide-react';
import { useAuth } from './useAuth';
import { errorMessage, FieldErrors, getPasswordStrength, validatePassword } from '../../services/account/validation';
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

  useEffect(() => {
    setName(auth.user?.name ?? '');
  }, [auth.user?.id, auth.user?.name]);

  const saveProfile = async (event: React.FormEvent) => {
    event.preventDefault();
    if (profileLock.current) return;
    profileLock.current = true;
    setProfileBusy(true);
    setProfileMessage({ error: '', success: '' });
    try {
      await auth.updateProfile(name);
      setProfileMessage({ error: '', success: 'Profile updated.' });
    } catch (failure) {
      setProfileMessage({ error: errorMessage(failure), success: '' });
    } finally {
      profileLock.current = false;
      setProfileBusy(false);
    }
  };

  const [passwords, setPasswords] = useState({
    currentPassword: '',
    newPassword: '',
    confirmPassword: '',
  });
  const [passwordErrors, setPasswordErrors] = useState<FieldErrors>({});
  const [passwordBusy, setPasswordBusy] = useState(false);
  const [passwordMessage, setPasswordMessage] = useState({ error: '', success: '' });
  const passwordStrength = useMemo(
    () => getPasswordStrength(passwords.newPassword),
    [passwords.newPassword]
  );

  const changePassword = async (event: React.FormEvent) => {
    event.preventDefault();
    const next = validatePassword(passwords);
    setPasswordErrors(next);
    setPasswordMessage({ error: '', success: '' });
    if (Object.keys(next).length) return;
    setPasswordBusy(true);
    try {
      await auth.changePassword(passwords);
      setPasswords({ currentPassword: '', newPassword: '', confirmPassword: '' });
      navigate('/login', { replace: true, state: { passwordChanged: true } });
    } catch (failure) {
      setPasswordMessage({ error: errorMessage(failure), success: '' });
    } finally {
      setPasswordBusy(false);
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-main dark:text-main">Account details</h1>
        <p className="text-xs sm:text-sm text-muted mt-0.5">
          Update your personal profile, manage your password, and view saved browser addresses.
        </p>
      </div>

      {/* Personal Information */}
      <section className={panelClass}>
        <div className="flex items-center gap-2.5 mb-4">
          <span className="w-8 h-8 rounded-lg bg-brand-tint dark:bg-primary/15 text-accent dark:text-primary flex items-center justify-center">
            <UserRound className="w-4 h-4" aria-hidden="true" />
          </span>
          <div>
            <h2 className="text-base font-bold text-main dark:text-main">Personal Information</h2>
            <p className="text-xs text-muted">Your display name and account email.</p>
          </div>
        </div>

        <form onSubmit={saveProfile} className="space-y-4 max-w-xl">
          <AccountField
            label="Full name"
            required
            minLength={2}
            maxLength={80}
            value={name}
            onChange={setName}
          />

          <div className="rounded-xl border border-border/80 dark:border-border bg-surface-soft/50 dark:bg-surface-elevated/40 px-3.5 py-2.5 flex items-center gap-2.5 text-xs sm:text-sm">
            <Mail className="w-4 h-4 text-muted shrink-0" aria-hidden="true" />
            <div>
              <span className="text-muted">Email address: </span>
              <span className="font-semibold text-main dark:text-main break-all">{auth.user?.email}</span>
            </div>
          </div>

          <FormMessage {...profileMessage} />

          <button
            className={buttonClass}
            type="submit"
            disabled={profileBusy || auth.busy || name.trim() === auth.user?.name}
          >
            {profileBusy ? 'Saving…' : 'Save profile'}
          </button>
        </form>
      </section>

      {/* Password & Security */}
      <section className={panelClass}>
        <div className="flex items-center gap-2.5 mb-4">
          <span className="w-8 h-8 rounded-lg bg-brand-tint dark:bg-primary/15 text-accent dark:text-primary flex items-center justify-center">
            <KeyRound className="w-4 h-4" aria-hidden="true" />
          </span>
          <div>
            <h2 className="text-base font-bold text-main dark:text-main">Password and Security</h2>
            <p className="text-xs text-muted">
              Update your account password. You will be asked to sign in again after changing it.
            </p>
          </div>
        </div>

        <form noValidate onSubmit={changePassword} className="space-y-4 max-w-xl">
          <AccountField
            label="Current password"
            name="currentPassword"
            required
            type="password"
            autoComplete="current-password"
            value={passwords.currentPassword}
            onChange={(currentPassword) =>
              setPasswords((current) => ({ ...current, currentPassword }))
            }
            error={passwordErrors.currentPassword}
          />

          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <AccountField
                label="New password"
                name="newPassword"
                required
                type="password"
                autoComplete="new-password"
                placeholder={`At least ${accountConfig.PASSWORD_MIN_LENGTH} characters`}
                value={passwords.newPassword}
                onChange={(newPassword) => setPasswords((current) => ({ ...current, newPassword }))}
                error={passwordErrors.newPassword}
              />
              {passwordStrength.score > 0 && (
                <div className="mt-2 space-y-1">
                  <div className="grid grid-cols-4 gap-1" aria-hidden="true">
                    {[1, 2, 3, 4].map((seg) => (
                      <span
                        key={seg}
                        className={`h-1 rounded-full ${
                          seg <= passwordStrength.score
                            ? passwordStrength.barClass
                            : 'bg-border dark:bg-border'
                        }`}
                      />
                    ))}
                  </div>
                  <p className={`text-[11px] font-medium ${passwordStrength.textClass}`}>
                    {passwordStrength.label}
                  </p>
                </div>
              )}
              <p className="mt-1 text-[11px] text-muted">
                Use {accountConfig.PASSWORD_MIN_LENGTH} to 128 characters.
              </p>
            </div>
            <AccountField
              label="Confirm new password"
              name="confirmPassword"
              required
              type="password"
              autoComplete="new-password"
              value={passwords.confirmPassword}
              onChange={(confirmPassword) =>
                setPasswords((current) => ({ ...current, confirmPassword }))
              }
              error={passwordErrors.confirmPassword}
            />
          </div>

          <FormMessage {...passwordMessage} />

          <button type="submit" disabled={passwordBusy || auth.busy} className={buttonClass}>
            {passwordBusy ? 'Changing password…' : 'Change password'}
          </button>
        </form>
      </section>

      {/* Addresses */}
      {accountConfig.SHOW_ADDRESSES && <AccountAddresses embedded />}
      {accountConfig.SHOW_CARD_DETAILS && <AccountCards />}
    </div>
  );
};
