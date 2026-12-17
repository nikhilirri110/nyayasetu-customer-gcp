"""incoming/: documents that arrive mid-demo (fictional)."""

import os

from lib import HALCYON, ROOT, save_docx, signatures

INCOMING = os.path.join(ROOT, "incoming")


def northwind_amendment() -> None:
    body = f"""
T: AMENDMENT NO. 2 TO MASTER PURCHASE AGREEMENT

C: Northwind Automation Corp. and {HALCYON}

C: Dated as of May 6, 2027

This AMENDMENT NO. 2 TO MASTER PURCHASE AGREEMENT (this "Amendment") is entered into as of May 6, 2027
(the "Amendment Effective Date") by and between Northwind Automation Corp., a Michigan corporation
("Customer"), and {HALCYON}, a Delaware corporation ("Supplier").

H: RECITALS

WHEREAS, Customer and Supplier are parties to that certain Master Purchase Agreement dated as of January
1, 2024, as amended by Amendment No. 1 dated as of September 8, 2025 (as so amended, the "Agreement");

WHEREAS, Customer has agreed to issue a three-year volume commitment for the HPS-L and HX-200 product
lines for Customer's Greenville, South Carolina facility, as set forth in the Release Schedule attached
hereto as Annex 1; and

WHEREAS, in consideration of such volume commitment, the parties desire to amend the Agreement as set
forth herein.

NOW, THEREFORE, in consideration of the mutual covenants herein and other good and valuable
consideration, the receipt and sufficiency of which are hereby acknowledged, the parties agree as
follows:

1. Definitions. Capitalized terms used but not defined in this Amendment have the meanings given in the
Agreement.

2. Amendment of Section 15.4. Section 15.4 of the Agreement is hereby deleted in its entirety and
replaced with the following:

"15.4 Change of Control. Supplier shall not undergo a Change of Control without the prior written
consent of Customer, which Customer may grant or withhold in its sole discretion. Supplier shall notify
Customer in writing of any proposed Change of Control not less than thirty (30) days before the
consummation thereof. If Supplier undergoes a Change of Control without Customer's prior written
consent, Customer may, in addition to any other remedy, terminate this Agreement and any outstanding
Releases immediately upon written notice, without liability of any kind to Supplier."

3. Deletion of Section 15.5. Section 15.5 of the Agreement is hereby deleted in its entirety and replaced
with "15.5 [Reserved]."

4. Deletion of Competitor Definition. Section 1.3 of the Agreement is hereby deleted in its entirety and
replaced with "1.3 [Reserved]." Customer's rights under Section 15.4 apply to any Change of Control of
Supplier, whether or not the acquirer is a competitor of Customer.

5. Volume Commitment. Customer commits to purchase Goods having an aggregate net value of not less than
$96,000,000 during the period from July 1, 2027 through June 30, 2030, in accordance with Annex 1.

6. Pricing. The productivity reduction under Section 3.1 of the Agreement is increased from two percent
(2%) to three percent (3%) effective January 1, 2028.

7. Effect of Amendment. Except as expressly set forth herein, the Agreement remains unmodified and in
full force and effect. From and after the Amendment Effective Date, each reference in the Agreement to
"this Agreement" shall mean the Agreement as amended by this Amendment.

8. Governing Law. This Amendment shall be governed by the laws of the State of Michigan.

9. Counterparts. This Amendment may be executed in counterparts, including by electronic signature, each
of which shall be deemed an original.
{signatures("IN WITNESS WHEREOF, the parties have executed this Amendment No. 2 as of the Amendment Effective Date.",
            [("Northwind Automation Corp.", "Laura Brennan-Okafor", "Vice President, Global Purchasing"),
             (HALCYON, "Dana Whitmore", "President and Chief Executive Officer")])}
"""
    save_docx("northwind-amendment-no-2.docx", body, base=INCOMING)


EML = """From: James Whitfield <jwhitfield@barrowlane.example>
To: J. Smith <jsmith@buyercounsel.example>
Cc: A. Rao <arao@buyercounsel.example>, Rebecca Tallis <rtallis@barrowlane.example>
Subject: Project Meridian - Seller closing conditions (FSNB payoff letter; escrow agent)
Date: Fri, 07 May 2027 16:42:10 -0400
Message-ID: <20270507204210.7731.jwhitfield@barrowlane.example>
MIME-Version: 1.0
Content-Type: text/plain; charset="us-ascii"
Content-Transfer-Encoding: 7bit

J.,

Following up on this afternoon's all-hands call on the Halcyon SPA (your matter 24-1182).

1. New closing condition - FSNB payoff letter. Our client will require, as a new
condition to Seller's obligation to close, that a customary payoff letter from First State
National Bank under the Credit Agreement dated as of October 15, 2024 be delivered no later
than three (3) Business Days before the Closing Date, together with the forms of lien
releases (including release of the pledge of Certificate No. C-1). We will circulate
proposed language for Section 7.3 of the SPA tonight. As you know, Section 2.7 of the
Credit Agreement requires three Business Days' notice to terminate the commitment, so we
need the payoff mechanics locked well ahead of Closing. Please note that the payoff
amount will be funded out of the Closing payment under Section 2.3(b).

2. Escrow agent. Please confirm the identity of the escrow agent for the $20,600,000
indemnity escrow by May 9, 2027 so that we can complete the bracketed items in the draft
Escrow Agreement and start KYC. Our client is fine with any of the three national banks
on your shortlist.

3. Kestrel. We are still working through the Kestrel consent request under the new supply
agreement and will revert separately.

We remain on track for signing on May 12.

Best regards,

James Whitfield
Partner
Barrow & Lane LLP
1100 Superior Avenue East, Suite 2000
Cleveland, Ohio 44114
+1 (216) 555-0148

This message may contain confidential and privileged information. If you are not the
intended recipient, please notify the sender and delete this message.
"""


def whitfield_email() -> None:
    os.makedirs(INCOMING, exist_ok=True)
    with open(os.path.join(INCOMING, "email-whitfield-closing-conditions.eml"), "w",
              encoding="ascii", newline="\r\n") as f:
        f.write(EML)


def build() -> None:
    northwind_amendment()
    whitfield_email()
