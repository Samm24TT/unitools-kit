# Invitation and password recovery setup

M2-03B built the application side. On December 20, 2026, the owner applied sections 1 to 3 to the production project. Section 4 is partly complete; the [deployment plan](DEPLOYMENT.md#3-before-the-first-invitation) records which checks passed. Each step needs the owner, and a person other than Claude must enter passwords and keys.

## How it works

1. The owner invites a student in the Supabase Dashboard (Authentication, Users, Invite user). A student who forgot a password asks for a link on `/forgot-password`.
2. The email links to `<site-url>/auth/confirm?type=…#token_hash=…`. Browsers never send the part after `#`, so the token stays out of request URLs and hosting logs. The page reads it in the browser and sends it only in the submitted form. A token in the query is not accepted. Opening that page only shows the new-password form, so mail scanners that follow links with GET cannot use the token up.
3. Submitting the form is one POST. The server checks the password, then verifies the token with `verifyOtp`, which needs no earlier browser session, and saves the password for the account the link was sent to, all in that request. It then signs out the account's other sessions. Nothing carries over between requests: no cookie, session or earlier sign-in can stand in for the link, and a used link cannot be used again.
4. If Supabase refuses the password after the link was verified, for example because the password matches the old one, the link is already used. The page says so and offers a new link. The password is checked locally first, so an invalid form never uses the link up.

This is the application's own rule. Supabase Auth itself accepts a password update from any signed-in session called directly with the public publishable key. Its `verifyOtp` sessions are recorded as `otp` whatever the link type, and Supabase treats `otp`, magic link and recovery sessions alike when it decides whether the current password is needed. So the platform settings in section 1 are what limit a direct call.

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
| Email provider, require the current password to change a password (CLI config: `require_current_password`) | On. Supabase then asks for the current password unless the session was signed in by a one-time password, magic link or recovery link, which includes the session an emailed link creates here. |
| Email provider, Secure password change (CLI config: `secure_password_change`) | On. Supabase then asks for reauthentication unless the session is under 24 hours old, which the session an emailed link creates is. |
| Notifications, Password changed | On (optional) |

## 2. Email templates

Set up SMTP (section 3) first: a Free project created on or after June 3, 2026 cannot edit templates while it uses the built-in sender. Then, under Authentication, Emails, Templates, paste each body exactly. The token must follow `#`, not `&`. The links use `{{ .SiteURL }}` and `{{ .TokenHash }}`, not `{{ .ConfirmationURL }}`, because the default link would put the session in a URL fragment that the server cannot read.

**Invite user.** Subject: `You are invited to AnyWeek`

```html
<h2>You are invited to AnyWeek</h2>
<p>Follow the link below to choose a password and finish setting up your account.</p>
<p><a href="{{ .SiteURL }}/auth/confirm?type=invite#token_hash={{ .TokenHash }}">Accept your invitation</a></p>
<p>The link works once and expires. If you were not expecting this invitation, ignore this email.</p>
```

**Reset password.** Subject: `Reset your AnyWeek password`

```html
<h2>Reset your password</h2>
<p>Follow the link below to choose a new password for your AnyWeek account.</p>
<p><a href="{{ .SiteURL }}/auth/confirm?type=recovery#token_hash={{ .TokenHash }}">Reset your password</a></p>
<p>The link works once and expires. If you did not ask for this, ignore this email. Your password will not change.</p>
```

The Confirm sign up, Magic link and Change email templates are unused: the application accepts only `invite` and `recovery` links. Keep email tracking and link rewriting off in any provider, because rewritten links stop working.

## 3. SMTP (needed before inviting anyone)

Supabase's built-in sender only reaches project team addresses and is limited to a few emails per hour, so students need a custom sender. The owner chose the dedicated Gmail account, which costs nothing and needs no domain. Sending through it, including to an INTI address, was verified by December 21, 2026.

1. On the dedicated Google account, turn on 2-Step Verification and create an app password. Google advises against app passwords where an alternative exists, so use this account for AnyWeek only.
2. Dashboard, Authentication, Emails, SMTP Settings, turn on Enable custom SMTP: host `smtp.gmail.com`, port `465`, username and sender address the Gmail address, sender name `AnyWeek`, password the app password. The owner types it; it is never shared or committed. Changing the Google password revokes it.
3. Under Rate Limits, keep 30 emails per hour. Leave the other limits at [Supabase's defaults](https://supabase.com/docs/guides/auth/rate-limits): 30 sign-ups and sign-ins, 150 token refreshes and 30 token verifications, each per 5 minutes. The owner confirmed all four values on `anyweek-prod` on December 29, 2026. [What they count](#what-the-sign-in-limits-count) is not obvious from their names. A personal Gmail account may send 500 a day.

If Gmail delivery fails the checklist, stop and tell the owner. Other providers need a purchased domain: Resend delivers only to its own account's address without one, and Brevo and SMTP2GO do not send as a Gmail address. A verified domain is also still required before weekly report emails.

Live weekly report emails are separate and deferred until after the initial private beta; see the [decisions](DECISIONS.md#m2-03b-invitation-acceptance-and-password-recovery).

### What the sign-in limits count

Supabase counts all but the email limit by IP address. By design it sees the address of the Vercel server, not the student's. **This is unverified on production.** Every call to Auth is made on the server: sign-in, session refresh, the reset request, the link check and saving a password. The browser client in `src/lib/supabase/browser.ts` is not used, and a built browser bundle contained no Supabase code. No call passes the student's address on. Supabase would accept one only [with a secret key and a setting turned on](https://supabase.com/docs/guides/auth/rate-limits/ip-forwarding), and the application has neither. This comes from the code, a local test of the installed library and Supabase's documentation. It stays unverified until the owner compares one of their own sign-ins in the production logs.

| Limit in the Dashboard | What it covers in AnyWeek |
| --- | --- |
| 150 token refreshes per 5 minutes | Password sign-ins, including failed ones, **and** session refreshes, together |
| 30 sign-ups and sign-ins per 5 minutes | Reset requests and saving a password, counted separately. Password sign-ins are not in it, despite its name |
| 30 token verifications per 5 minutes | Invitation and reset links, counted when the password form is submitted |
| 30 emails per hour | All invitation and reset emails of the project, whatever the address |

Up to 30 requests can be made at once; after that, each limit refills at its own rate. Vercel's [outgoing addresses change](https://vercel.com/docs/networking/static-ips) and are not published, so students share a limit whenever their requests leave from the same address, which cannot be predicted. When a limit is reached:

- a sign-in fails with the general "Sign-in failed" message, even with the right password;
- a student whose access token has expired (after one hour by default) counts as signed out until the limit passes. The browser keeps its session, so it then works again without a new sign-in. A save fails with a message and keeps the typed text. While the token is still valid, a refused refresh changes nothing;
- a reset request still says that an email was sent, because the page answers alike for every address.

## 4. Hosted verification checklist

Use a fictional address the owner can read and a fictional account. Do not use account R.

Status on December 21, 2026, for `anyweek-prod`: items marked deferred were postponed until after the private beta by the owner.

- [x] Sign-up and anonymous sign-ins are off; the Site URL and Redirect URLs match section 1.
- [x] Both templates are pasted from section 2 and SMTP is working.
- [x] Invite the fictional address. The email arrives from the AnyWeek sender and is not in spam. (It can land in spam; accepted for the beta. Opening the link showed only the form. The `curl` fetch was not run; university link scanning did not use the link up.) In a clean browser, open the link: the page shows the password form and nothing else changes. Fetch the same link with `curl`; the link still works afterwards.
- [x] Both password-update settings in section 1 exist in the hosted project and are on. If either does not, tell the engineer: nothing then limits a direct API call from a signed-in session.
- [x] With the owner's approval, send one invitation to a real INTI address whose holder agreed to help, and open it from INTI mail. University link scanning must keep the part after `#`. Delete the account afterwards.
- [ ] (Deferred) Submit a short password and a mismatched pair: the page rejects them and the link still works afterwards.
- [x] Choose a password twice, and sign in with it. Confirm the account sees only its own data and that saving worked with both settings on.
- [x] Open the used link again: the page reports an invalid link. (The link is verified on submission, so this was checked by submitting it again.)
- [x] Request a reset for the account and for an address with no account. Both pages show the same message; only the real address receives an email.
- [x] Use the reset link, confirm other sessions are signed out and the old password is refused. Supabase signs out sessions by revoking their refresh tokens, so an access token already issued may keep working until it expires (one hour by default); shorten the JWT expiry in Supabase if that matters.
- [ ] (Deferred) Use a second reset link and submit the account's current password. The page must say the link was used and offer a new one.
- [x] With an ordinary session of the fictional account, try a direct password update through the Auth API without the current password. It must be refused.
- [ ] (Deferred) Request a reset for an invited address that has not accepted yet, and note which email arrives. If it is the Confirm sign up template, ask the owner whether to support that link type.
- [ ] (Deferred) Open a reset link while signed in as another account and save a password: the confirmation names the link's account, and the other account's password is unchanged.
- [x] Hosting and Supabase logs hold no `token_hash`, password or full link.
- [x] Delete the fictional account afterwards. The owner deleted the test accounts on December 26 and after the December 28, 2026 deployment checks. Account R was deleted on December 21, after its own check.
