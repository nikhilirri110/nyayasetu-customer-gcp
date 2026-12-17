// GET /addins/outlook/commands.html — the FunctionFile Outlook requires for
// add-in commands. Nyaya Setu's buttons only open the task pane, so this page
// just initialises Office.js.
export const dynamic = 'force-static';

export function GET() {
  const html = `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><title>Nyaya Setu</title>
<script src="https://appsforoffice.microsoft.com/lib/1/hosted/office.js"></script>
<script>Office.onReady(function () {});</script>
</head><body></body></html>`;
  return new Response(html, { headers: { 'Content-Type': 'text/html; charset=utf-8' } });
}
