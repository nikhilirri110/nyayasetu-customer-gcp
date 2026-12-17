// GET /addins/word/manifest.xml — Office Add-in manifest for Microsoft Word.
// Every URL uses the origin the request arrived on (Traefik's
// x-forwarded-proto/host in production), so the same build serves any domain.
import { requestOrigin } from '@/app/api/os/addin/_shared';
import { terms } from '@/lib/os/country';

export const dynamic = 'force-dynamic';

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

export function GET(req: Request) {
  const o = esc(requestOrigin(req));
  const xml = `<?xml version="1.0" encoding="UTF-8"?>
<!-- Nyaya Setu for Microsoft Word. Served from ${o}. See docs/v5/OFFICE.md. -->
<OfficeApp
  xmlns="http://schemas.microsoft.com/office/appforoffice/1.1"
  xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"
  xmlns:bt="http://schemas.microsoft.com/office/officeappbasictypes/1.0"
  xmlns:ov="http://schemas.microsoft.com/office/taskpaneappversionoverrides"
  xsi:type="TaskPaneApp">
  <Id>3e0c7a52-9d41-4b8e-a6f3-2c51d08b7e94</Id>
  <Version>5.0.0.0</Version>
  <ProviderName>Nyaya Setu</ProviderName>
  <DefaultLocale>en-US</DefaultLocale>
  <DisplayName DefaultValue="Nyaya Setu" />
  <Description DefaultValue="Review, redline, ask and draft with Nyaya Setu inside Word, against your playbook and the ${terms().matter} record, with verified quotes." />
  <IconUrl DefaultValue="${o}/addins/icon-32.png" />
  <HighResolutionIconUrl DefaultValue="${o}/addins/icon-64.png" />
  <SupportUrl DefaultValue="${o}/settings" />
  <AppDomains>
    <AppDomain>${o}</AppDomain>
  </AppDomains>
  <Hosts>
    <Host Name="Document" />
  </Hosts>
  <Requirements>
    <Sets DefaultMinVersion="1.3">
      <Set Name="WordApi" MinVersion="1.3" />
    </Sets>
  </Requirements>
  <DefaultSettings>
    <SourceLocation DefaultValue="${o}/addin/word" />
  </DefaultSettings>
  <Permissions>ReadWriteDocument</Permissions>
  <VersionOverrides xmlns="http://schemas.microsoft.com/office/taskpaneappversionoverrides" xsi:type="VersionOverridesV1_0">
    <Hosts>
      <Host xsi:type="Document">
        <DesktopFormFactor>
          <GetStarted>
            <Title resid="GetStarted.Title" />
            <Description resid="GetStarted.Description" />
            <LearnMoreUrl resid="GetStarted.LearnMoreUrl" />
          </GetStarted>
          <ExtensionPoint xsi:type="PrimaryCommandSurface">
            <OfficeTab id="TabHome">
              <Group id="Nyaya Setu.Group">
                <Label resid="Group.Label" />
                <Icon>
                  <bt:Image size="16" resid="Icon.16" />
                  <bt:Image size="32" resid="Icon.32" />
                  <bt:Image size="80" resid="Icon.80" />
                </Icon>
                <Control xsi:type="Button" id="Nyaya Setu.Open">
                  <Label resid="Button.Label" />
                  <Supertip>
                    <Title resid="Button.Label" />
                    <Description resid="Button.Tooltip" />
                  </Supertip>
                  <Icon>
                    <bt:Image size="16" resid="Icon.16" />
                    <bt:Image size="32" resid="Icon.32" />
                    <bt:Image size="80" resid="Icon.80" />
                  </Icon>
                  <Action xsi:type="ShowTaskpane">
                    <TaskpaneId>Nyaya Setu.Pane</TaskpaneId>
                    <SourceLocation resid="Taskpane.Url" />
                  </Action>
                </Control>
              </Group>
            </OfficeTab>
          </ExtensionPoint>
        </DesktopFormFactor>
      </Host>
    </Hosts>
    <Resources>
      <bt:Images>
        <bt:Image id="Icon.16" DefaultValue="${o}/addins/icon-16.png" />
        <bt:Image id="Icon.32" DefaultValue="${o}/addins/icon-32.png" />
        <bt:Image id="Icon.80" DefaultValue="${o}/addins/icon-80.png" />
      </bt:Images>
      <bt:Urls>
        <bt:Url id="Taskpane.Url" DefaultValue="${o}/addin/word" />
        <bt:Url id="GetStarted.LearnMoreUrl" DefaultValue="${o}/settings" />
      </bt:Urls>
      <bt:ShortStrings>
        <bt:String id="Group.Label" DefaultValue="Nyaya Setu" />
        <bt:String id="Button.Label" DefaultValue="Nyaya Setu" />
        <bt:String id="GetStarted.Title" DefaultValue="Nyaya Setu is ready" />
      </bt:ShortStrings>
      <bt:LongStrings>
        <bt:String id="Button.Tooltip" DefaultValue="Review, redline, ask and draft with Nyaya Setu against your playbook and the ${terms().matter} record." />
        <bt:String id="GetStarted.Description" DefaultValue="Open Nyaya Setu on the Home tab and pair it once with the code from CouncilGPT Settings." />
      </bt:LongStrings>
    </Resources>
  </VersionOverrides>
</OfficeApp>
`;
  return new Response(xml, {
    headers: {
      'Content-Type': 'application/xml; charset=utf-8',
      'Content-Disposition': 'inline; filename="councilgpt-word.xml"',
      'Cache-Control': 'no-store',
    },
  });
}
