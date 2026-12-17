// GET /addins/outlook/manifest.xml — Office Add-in manifest for Outlook
// (read + compose). URLs follow the request origin, as for Word.
import { requestOrigin } from '@/app/api/os/addin/_shared';
import { terms } from '@/lib/os/country';

export const dynamic = 'force-dynamic';

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

function group(surface: 'read' | 'compose') {
  const id = surface === 'read' ? 'Read' : 'Compose';
  return `<ExtensionPoint xsi:type="Message${id}CommandSurface">
            <OfficeTab id="TabDefault">
              <Group id="Nyaya Setu.${id}.Group">
                <Label resid="Group.Label" />
                <Control xsi:type="Button" id="Nyaya Setu.${id}.Open">
                  <Label resid="Button.Label" />
                  <Supertip>
                    <Title resid="Button.Label" />
                    <Description resid="Button.${id}.Tooltip" />
                  </Supertip>
                  <Icon>
                    <bt:Image size="16" resid="Icon.16" />
                    <bt:Image size="32" resid="Icon.32" />
                    <bt:Image size="80" resid="Icon.80" />
                  </Icon>
                  <Action xsi:type="ShowTaskpane">
                    <SourceLocation resid="Taskpane.Url" />
                  </Action>
                </Control>
              </Group>
            </OfficeTab>
          </ExtensionPoint>`;
}

export function GET(req: Request) {
  const o = esc(requestOrigin(req));
  const xml = `<?xml version="1.0" encoding="UTF-8"?>
<!-- Nyaya Setu for Outlook. Served from ${o}. See docs/v5/OFFICE.md. -->
<OfficeApp
  xmlns="http://schemas.microsoft.com/office/appforoffice/1.1"
  xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"
  xmlns:bt="http://schemas.microsoft.com/office/officeappbasictypes/1.0"
  xmlns:mailappor="http://schemas.microsoft.com/office/mailappversionoverrides/1.0"
  xsi:type="MailApp">
  <Id>8b51d2e6-4f0a-4c73-9e28-71a6c3f05d19</Id>
  <Version>5.0.0.0</Version>
  <ProviderName>Nyaya Setu</ProviderName>
  <DefaultLocale>en-US</DefaultLocale>
  <DisplayName DefaultValue="Nyaya Setu" />
  <Description DefaultValue="Summarize, draft replies and file correspondence to the ${terms().matter} with Nyaya Setu. You review and send." />
  <IconUrl DefaultValue="${o}/addins/icon-64.png" />
  <HighResolutionIconUrl DefaultValue="${o}/addins/icon-128.png" />
  <SupportUrl DefaultValue="${o}/settings" />
  <AppDomains>
    <AppDomain>${o}</AppDomain>
  </AppDomains>
  <Hosts>
    <Host Name="Mailbox" />
  </Hosts>
  <Requirements>
    <Sets>
      <Set Name="Mailbox" MinVersion="1.3" />
    </Sets>
  </Requirements>
  <FormSettings>
    <Form xsi:type="ItemRead">
      <DesktopSettings>
        <SourceLocation DefaultValue="${o}/addin/outlook" />
        <RequestedHeight>450</RequestedHeight>
      </DesktopSettings>
    </Form>
    <Form xsi:type="ItemEdit">
      <DesktopSettings>
        <SourceLocation DefaultValue="${o}/addin/outlook" />
      </DesktopSettings>
    </Form>
  </FormSettings>
  <Permissions>ReadWriteItem</Permissions>
  <Rule xsi:type="RuleCollection" Mode="Or">
    <Rule xsi:type="ItemIs" ItemType="Message" FormType="Read" />
    <Rule xsi:type="ItemIs" ItemType="Message" FormType="Edit" />
  </Rule>
  <DisableEntityHighlighting>false</DisableEntityHighlighting>
  <VersionOverrides xmlns="http://schemas.microsoft.com/office/mailappversionoverrides" xsi:type="VersionOverridesV1_0">
    <Requirements>
      <bt:Sets DefaultMinVersion="1.3">
        <bt:Set Name="Mailbox" />
      </bt:Sets>
    </Requirements>
    <Hosts>
      <Host xsi:type="MailHost">
        <DesktopFormFactor>
          <FunctionFile resid="Commands.Url" />
          ${group('read')}
          ${group('compose')}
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
        <bt:Url id="Taskpane.Url" DefaultValue="${o}/addin/outlook" />
        <bt:Url id="Commands.Url" DefaultValue="${o}/addins/outlook/commands.html" />
      </bt:Urls>
      <bt:ShortStrings>
        <bt:String id="Group.Label" DefaultValue="Nyaya Setu" />
        <bt:String id="Button.Label" DefaultValue="Nyaya Setu" />
      </bt:ShortStrings>
      <bt:LongStrings>
        <bt:String id="Button.Read.Tooltip" DefaultValue="Summarize this email, draft a reply for your review, or add it to the ${terms().matter}." />
        <bt:String id="Button.Compose.Tooltip" DefaultValue="Improve this draft with Nyaya Setu. You review and send." />
      </bt:LongStrings>
    </Resources>
  </VersionOverrides>
</OfficeApp>
`;
  return new Response(xml, {
    headers: {
      'Content-Type': 'application/xml; charset=utf-8',
      'Content-Disposition': 'inline; filename="councilgpt-outlook.xml"',
      'Cache-Control': 'no-store',
    },
  });
}
