# Invitation and password recovery setup

M2-03B built the application side. Nothing below has been applied to a hosted project. Each step needs the owner, and a person other than Claude must enter passwords and keys.

## How it works

1. The owner invites a student in the Supabase Dashboard (Authentication, Users, Invite user). A student who forgot a password asks for a link on `/forgot-password`.
2. The email links to `<site-url>/auth/confirm?type=…&token_hash=…`. Opening that page only shows a **Continue** button, so mail scanners that follow links with GET cannot use the token up.
3. Continue is a POST. The server verifies the token with `verifyOtp`, which needs no earlier browser session, and signs the student in. Supabase records that a link did so, with the time, in the session's signed token (the `amr` claim).
4. `/auth/set-password` and its action accept a new password only from a session with a `recovery` or `invite` entry less than 15 minutes old, so a session from an ordinary sign-in cannot use them. Saving the password signs out other sessions, ends the link session and starts an ordinary one with the new password.

That is the application's own restriction. Supabase Auth itself accepts a password update from any signed-in session called directly with the public publishable key, so the platform settings in section 1 are what stop that.

Registration stays closed. The application never uses a service-role key for any of this, never builds a redirect from a request, and answers every reset request alike.

## 1. Authentication settings

In the Supabase Dashboard, under Authentication:

| Setting | Value |
| --- | --- |
| Sign In / Providers, Allow new users to sign up | Off |
| Sign In / Providers, Allow anonymous sign-ins | Off |
| URL Configuration, Site URL | The application origin, for example `https://<app-origin>`. For local checks, `http://127.0.0.1:3000`. |
| URL Configuration, Redirect URLs | `<site-url>/auth/confirm` only, one entry per origin. The application passes no redirect, so nothing else is needed. |
| Sign In / Providers, Email, Minimum password length | 8 (the application also requires 8) |
| Sign In / Providers, Email, Email OTP expiration | 3600 seconds or less. This is how long an emailed link works. |
| Email provider, require the current password to change a password (CLI config: `require_current_password`) | On. Supabase then asks for the current password unless the session was signed in by a recovery link, one-time password or magic link. |
| Email provider, Secure password change (CLI config: `secure_password_change`) | On. Supabase then asks for reauthentication or a recent sign-in. |
| Notifications, Password changed | On (optional) |

## 2. Email templates

Authentication, Emails, Templates. Paste each body exactly. The links use `{{ .SiteURL }}` and `{{ .TokenHash }}`, not `{{ .ConfirmationURL }}`, because the default link would put the session in a URL fragment that the server cannot read.

**Invite user.** Subject: `You are invited to UniTools Kit`

```html
<h2>You are invited to UniTools Kit</h2>
<p>Follow the link below to choose a password and finish setting up your account.</p>
<p><a href="{{ .SiteURL }}/auth/confirm?type=invite&token_hash={{ .TokenHash }}">Accept your invitation</a></p>
<p>The link works once and expires. If you were not expecting this invitation, ignore this email.</p>
```

**Reset password.** Subject: `Reset your UniTools Kit password`

```html
<h2>Reset your password</h2>
<p>Follow the link below to choose a new password for your UniTools Kit account.</p>
<p><a href="{{ .SiteURL }}/auth/confirm?type=recovery&token_hash={{ .TokenHash }}">Reset your password</a></p>
<p>The link works once and expires. If you did not ask for this, ignore this email. Your password will not change.</p>
```

The Confirm sign up, Magic link and Change email templates are unused: the application accepts only `invite` and `recovery` links. Keep email tracking and link rewriting off in any provider, because rewritten links stop working.

## 3. SMTP (needed before inviting anyone)

Supabase's built-in sender only reaches project team addresses and is limited to a few emails per hour, so students need a custom sender. Sending real email also needs a verified domain, a purchase the owner decides.

1. Choose the sending domain and verify it with the provider (SPF, DKIM and DMARC records). Resend is the proposed provider.
2. In the provider, create a key limited to sending.
3. Dashboard, Authentication, Emails, SMTP Settings, turn on Enable custom SMTP. For Resend: host `smtp.resend.com`, port `465`, username `resend`, password the key. The owner types the key; it is never shared or committed.
4. Sender: a no-reply address on the verified domain with the name `UniTools Kit`.
5. Under Rate Limits, set emails per hour to a value that fits the beta, such as 30.

Live weekly report emails are separate and deferred until after the initial private beta; see the [decisions](DECISIONS.md#m2-03b-invitation-acceptance-and-password-recovery).

## 4. Hosted verification checklist

Use a fictional address the owner can read and a fictional account. Do not use account R.

- [ ] Sign-up and anonymous sign-ins are off; the Site URL and Redirect URLs match section 1.
- [ ] Both templates are pasted from section 2 and SMTP is working.
- [ ] Invite the fictional address. In a clean browser, open the link: the page shows **Continue** and nothing else changes. Fetch the same link with `curl`; the link still works afterwards.
- [ ] Both password-update settings in section 1 exist in the hosted project and are on. If either does not, tell the engineer: the application restriction then is the only guard against a direct API call.
- [ ] Continue and check that the page offers the password form. Supabase must record `recovery` or `invite` in the session's `amr` claim for this to work; the credential-free fixture cannot prove it. A normal sign-in must show "Open your emailed link" instead.
- [ ] Choose a password twice, and sign in with it. Confirm the account sees only its own data.
- [ ] Open the used link again: the page reports an invalid link.
- [ ] Request a reset for the account and for an address with no account. Both pages show the same message; only the real address receives an email.
- [ ] Use the reset link, confirm other sessions are signed out and the old password is refused.
- [ ] With an ordinary session of the fictional account, try a direct password update through the Auth API without the current password. It must be refused.
- [ ] Request a reset for an invited address that has not accepted yet, and note which email arrives. If it is the Confirm sign up template, ask the owner whether to support that link type.
- [ ] Open a reset link while signed in as another account: the page names the link's account.
- [ ] Hosting and Supabase logs hold no `token_hash`, password or full link.
- [ ] Delete the fictional account afterwards. Account R and its retained data are unchanged.
