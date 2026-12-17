# User Guide

Welcome to **LISA**! This guide outlines the core workflows and how to get the most out of your specialized legal assistant.

## The Dashboard Workspace
When you log in, you will be greeted by the general dashboard. The left-side navigation sidebar (`/components/app-sidebar.tsx`) allows you to traverse through cases, vault storage, intelligent reviews, and your main AI assistant conversational window. 

> **Important Concept: "Active Case"**
> By default, your interactions reflect either "No Case Selected" or an actively selected case. All actions—like documents seen in the Vault or variables the Assistant considers—are securely tied to whatever case you have selected in the top switcher.  

## 1. Using the AI Assistant
Navigate to the **Assistant** tab to converse directly with LISA.
- **Normal Chat:** Directly ask legal queries. The Orchestrator will automatically delegate complex nuances to dedicated specialists (e.g., Corporate Specialist).
- **Attachments:** Use the `[+]` Action menu near your chat input to upload local files directly or recall documents safely from your Vault.
- **Progressive Workflows:** Need help structuring an outcome? Click the `[+]` menu, and select **"Attach Workflow"**. You can load predefined workflows (e.g., "Client Intake Form"), and the Assistant will sequentially ask you step-by-step questions, tracking your progress via a visual banner at the top until completion.
- **Mode (Quick / Standard / Deep):** the pill next to **Case search** sets how hard LISA thinks for this chat. *Quick* gives fast answers for simple questions and follow-ups. *Standard* (the default) uses a fast model for questions and research and switches to the strongest model automatically when you ask it to draft or review a document. *Deep* runs everything on the strongest model at maximum rigor with a bigger research budget — use it for a brief, a decisive research memo, or a contract you will sign. Each answer shows which model and effort produced it in small text underneath.
- **Drafting:** ask for any document ("Draft a motion to dismiss…", "Prepare a mutual NDA…"). With a case open LISA reads the vault, verifies authority where case-law search is on, builds a formatted Word file (captions, numbering, footnotes, signature blocks), checks it, and saves it to the vault. Its final message lists the placeholders you still need to fill.
- **Reviewing and redlining:** ask LISA to review, redline, or compare an agreement in the vault. Edits to an existing Word document are saved as native **tracked changes** in a new version, so you open the file in Word and accept or reject each change as usual.
- **Research:** questions about what the law is get a verified answer with clickable source chips when **Case search** is on. When it is off, LISA says so and gives general doctrine only, never invented citations.

## 2. Managing Cases & the Vault
Navigate to the **Vault** to manage case-specific assets.
- **Upload:** Drop PDFs, DOCX, or text files directly. Behind the scenes, we automatically securely extract pure text out of these documents, indexing them for the AI to "read" later on your behalf.
- **Review:** Instead of re-downloading files locally every time you need to skim, rely on our embedded PDF and fast DOCX drawer preview features directly inside your browser.

## 3. Initial Client Onboarding (Intake)
Have raw client dictations or quick voice notes?
Use the **Intake Module**. Press record, dictate notes about an incident or a new client brief, and watch the platform automatically transcribe, parse, and formulate standardized informational summary cards cleanly assigned under the parent case.

## 4. Playbooks & Automated Review
Have giant piles of discovery docs?
- Establish **"Playbooks"** to determine extraction architectures (i.e., you tell the AI exactly which formats and information values you care about retrieving).
- Running these via the **Review** tools automatically sifts through Vault files, lifting variables seamlessly without manually typing repetitious prompts.