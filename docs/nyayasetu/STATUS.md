# Nyaya Setu: where things stand (8 November 2026)

## Live now

| What | Where |
|---|---|
| Console (super admin) | https://nyayasetu.councilgpt.com |
| Medha's Law (private instance) | https://medhaslaw.nyayasetu.councilgpt.com |
| Live India site (untouched) | https://app.in.councilgpt.com |

Version c348446 on both. Sign-in is by an emailed code first, password second. Medha's Law's license: 10 seats, valid until 8 February 2027, ₹25,000 a month AI budget, voice and cause lists on. The invitation went to themanth2012@gmail.com (SES accepted it). It lasts 7 days.

## Your first steps

1. **Sign in to the console.** Go to https://nyayasetu.councilgpt.com/login and use themanth2012@gmail.com.
   - Password: it is `PLATFORM_ADMIN_PASSWORD` from the live India `.env.prod`, which may differ from your current live-site password if you changed it in the app. You can also sign in with "Email me a code".
   - Then scan the authenticator QR code it shows, and keep the recovery codes.
2. **Accept the Medha's Law invitation** from your email and set a password. Then open https://medhaslaw.nyayasetu.councilgpt.com.
3. **Onboard your two pilot firms** from the console with "Onboard a firm". Each takes a few minutes, and the page follows along.

## Capacity

The server has 6 CPUs and 11 GB of memory. Each firm uses about 1.3 GB. With the live site, the console and Medha's Law running, there is room for about three more firms. The console warns when memory gets short.

## Backups

- **Nightly:** at 01:30 IST to `s3://councilgpt-in-backups/nyayasetu/<firm>/nightly/`. The 14 newest are kept.
- **Pre-upgrade:** one before every upgrade.
- **Console:** the console's own database goes under `nyayasetu/_console/`.

Tonight's restore drill on Medha's Law: backup to S3, restore, and the same records came back. The live India site was never restarted.

## Medha's Law's data (copied 8 November)

| | Production (us.councilgpt.com) | Medha's Law on Nyaya Setu |
|---|---|---|
| Cases | 143 | 143 |
| Documents with a file | 795 | 795 |
| Conversation messages | | 1,041 |
| Lawyer accounts | | 5, all deactivated |

- **Text:** 652 documents have readable text; 143 are scans with no text.
- **Files:** 1,049 production documents had no stored file and were not copied.
- **Your access:** themanth2012@gmail.com is on every case.
- **Your lawyers:** sampath@, srini@, nprakash@, viranga@ and one colleague are deactivated, so they get nothing from the instance. When you switch them over, reactivate them in the console (Medha's Law, People); they sign in with an emailed code.
- **Copying:** us.councilgpt.com was only read. The temporary snapshot is deleted from both servers.
- **Cause lists:** they match once each advocate's printed name is set on the Identity page, or firm-wide in Admin.

## Do this first: rotate the backup key

Until a fix tonight, upgrades passed the S3 backup key (`BACKUP_S3_ACCESS_KEY`, copied from the live site) into Medha's Law's engine container. It is gone from the container now (checked), and Medha's Law had no documents, so nothing untrusted ran beside it. The key can still reach the live India site's backups, so rotate it:

1. In AWS, create a new access key for the same user.
2. Put it in both `/home/ubuntu/councilgpt/.env.prod` and `/opt/nyayasetu/base.env`.
3. Delete the old key.

Better still, give Nyaya Setu its own key, limited to the `nyayasetu/` prefix.

## Not done, and why

- **Design pass.** No design pass was done on the firm screens: they are the existing v5 screens, renamed.

- **Gmail, Outlook and Google Drive connections** are off on firm subdomains, because their sign-in redirect addresses are registered only for `app.in.councilgpt.com`.
- **The phone line, Lisa's browser and the mobile app** are off for firm instances (as agreed).
- **Backup key.** The backup key is the live site's key. A key limited to the `nyayasetu/` folder is safer and needs your AWS console.

## How to run it

See `deploy/nyayasetu/README.md`. Everything is under `/opt/nyayasetu` on the India server.

## Removing it

`docker exec ns-console-provisioner ns destroy-all`, then delete the two DNS records. The README has the full steps.
