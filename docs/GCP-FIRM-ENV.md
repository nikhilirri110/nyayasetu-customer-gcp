# Customer-owned GCP environment selection

Deploy the matching Terraform worker and central console together. Keep onboarding paused until both have restarted. Existing firms need no rollout. The new upload endpoint requires the updated worker.

For a new firm, the customer administrator creates the empty `<slug>-base-env` secret and grants the deployment identity metadata read and version add permissions on that secret. The runtime account needs access to read its value.

- **Leave the file blank** and choose **Verify GCP access** to use the enabled latest version in the customer's project. Disabled or unreadable versions block automatic fallback.
- **Empty firm secret** — the worker reads `TYPE3_SOURCE_BASE_ENV_SECRET` from the central configuration. Use plain single-line `LLM_PROVIDER=gemini` and `MODEL_CHAT` values. Only approved model names and voice or Gemini locations are copied. Project IDs are set to the customer project. SMTP passwords, API keys and platform credentials are excluded. Supply a complete customer file if other credentials are needed.
- **Upload a complete file** to save it immediately into the named firm secret. Confirm replacement when prompted. A new version becomes current even if you later abandon onboarding. Previous versions remain in Secret Manager. Avoid concurrent edits. Removing the file selection does not undo a saved upload.
- Earlier project-wide staging uploads are not automatically shared across firms in client-managed GCP. If the firm secret is empty and you need the old upload, supply the approved file again. Legacy Terraform-managed customer environments retain their original source selection.

Verify the displayed configuration source and project before starting the VM. Onboarding cannot rotate a registered firm's credentials. Use the customer's approved rotation process for existing deployments.

Run worker checks with `node --test deploy/nyayasetu/terraform-worker/gcp-firm-env.check.mjs`.
