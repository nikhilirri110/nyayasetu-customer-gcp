"""02-commercial: customer, supplier, distribution, license and JDA contracts (fictional)."""

from lib import HALCYON, HALCYON_ADDR, general_provisions, save_docx, signatures

KESTREL = "Kestrel Logistics Corp."
KESTREL_ADDR = "1900 Commerce Street, Suite 1400, Fort Worth, Texas 76102"


def kestrel_msa() -> None:
    body = f"""
T: MASTER SERVICES AGREEMENT

C: between

C: {KESTREL} and {HALCYON}

C: Dated as of March 1, 2023

This MASTER SERVICES AGREEMENT (this "Agreement") is entered into as of March 1, 2023 (the
"Effective Date") by and between {KESTREL}, a Texas corporation ("Kestrel"), and {HALCYON}, a
Delaware corporation ("Customer"). Kestrel and Customer are each referred to herein as a "party" and
together as the "parties."

H: RECITALS

WHEREAS, Kestrel is engaged in the business of providing third-party logistics services, including
inbound freight management, bonded and non-bonded warehousing, kitting and outbound fulfillment;

WHEREAS, Customer manufactures precision motion-control components at facilities located in Dayton,
Ohio and desires to engage Kestrel to provide certain logistics services in support of such
operations; and

WHEREAS, Kestrel desires to provide such services to Customer on the terms and subject to the
conditions set forth in this Agreement.

NOW, THEREFORE, in consideration of the mutual covenants, terms and conditions set out herein, and
for other good and valuable consideration, the receipt and sufficiency of which are hereby
acknowledged, the parties agree as follows:

H: ARTICLE 1. DEFINITIONS

1.1 Defined Terms. Capitalized terms used in this Agreement have the meanings set forth below or in
the Section in which they are first defined.

"Affiliate" of a Person means any other Person that directly or indirectly, through one or more
intermediaries, controls, is controlled by, or is under common control with, such Person. The term
"control" (including the terms "controlled by" and "under common control with") means the
possession, directly or indirectly, of the power to direct or cause the direction of the management
and policies of a Person, whether through the ownership of voting securities, by contract or
otherwise.

"Average Monthly Fees" means the quotient obtained by dividing (a) the aggregate Fees invoiced by
Kestrel to Customer under this Agreement and all Statements of Work during the twelve (12) full
calendar months immediately preceding the date of the applicable termination Notice, by (b) twelve
(12).

"Business Day" means any day other than a Saturday, Sunday or a day on which commercial banks in
Fort Worth, Texas are authorized or required by law to close.

"Change of Control" means, with respect to Customer, the occurrence of any of the following, whether
in a single transaction or a series of related transactions: (a) any Person or group of Persons
acting in concert acquires, directly or indirectly, beneficial ownership of more than fifty percent
(50%) of the outstanding voting equity securities of Customer, whether by merger, consolidation,
sale or purchase of equity, operation of law or otherwise; (b) the sale, lease or other disposition
of all or substantially all of the assets of Customer; or (c) any merger or consolidation of
Customer with or into another Person following which the holders of the voting equity securities of
Customer immediately prior thereto hold less than fifty percent (50%) of the voting power of the
surviving or resulting entity.

"Fees" means the fees and charges payable by Customer for the Services, as set forth in Exhibit B
(Fee Schedule) and in each applicable Statement of Work.

"Person" means any individual, corporation, partnership, limited liability company, trust,
association, governmental authority or other entity.

"Services" means the logistics services described in Exhibit A and in each Statement of Work.

"Statement of Work" means each statement of work entered into by the parties pursuant to Section
2.2 and referencing this Agreement.

H: ARTICLE 2. SERVICES

2.1 Provision of Services. Kestrel shall provide the Services to Customer in accordance with the terms
of this Agreement, each applicable Statement of Work and the service levels set forth in Exhibit C
(the "Service Levels").

2.2 Statements of Work. The parties may from time to time enter into Statements of Work describing
additional or modified Services. Each Statement of Work shall be governed by and incorporated into
this Agreement. In the event of a conflict between this Agreement and a Statement of Work, this
Agreement shall control unless the Statement of Work expressly identifies the provision of this
Agreement that it is intended to modify.

2.3 Personnel. Kestrel shall assign a dedicated account manager to Customer and shall ensure that all
personnel performing Services are appropriately trained, qualified and, where required by
applicable law, licensed.

2.4 Facilities. Kestrel shall perform warehousing Services at its distribution center located at 4800
Alum Creek Drive, Columbus, Ohio 43207 (the "Columbus DC") or at such other facility as Customer may
approve in writing, such approval not to be unreasonably withheld.

H: ARTICLE 3. SERVICE LEVELS

3.1 Performance Standards. Kestrel shall meet or exceed the Service Levels. If Kestrel fails to meet
any Service Level in any calendar month, Kestrel shall issue the service credits specified in
Exhibit C, which shall be Customer's sole monetary remedy for such failure except in the case of a
Chronic Failure.

3.2 Chronic Failure. A "Chronic Failure" occurs if Kestrel fails to meet the same Service Level in any
three (3) months within a rolling six (6) month period. Upon a Chronic Failure, Customer may terminate
the affected Statement of Work upon Notice without payment of any termination charge.

H: ARTICLE 4. CUSTOMER OBLIGATIONS

4.1 Forecasts. Customer shall provide Kestrel with a rolling ninety (90) day non-binding volume
forecast on or before the fifth (5th) Business Day of each calendar month.

4.2 Cooperation. Customer shall provide Kestrel with timely access to information, personnel and
systems reasonably required for Kestrel to perform the Services.

H: ARTICLE 5. TERM

5.1 Initial Term. This Agreement commences on the Effective Date and continues for a period of five
(5) years (the "Initial Term"), unless earlier terminated in accordance with Article 8 or Article 9.

5.2 Renewal. Upon expiration of the Initial Term, this Agreement shall automatically renew for
successive one (1) year periods (each, a "Renewal Term") unless either party gives Notice of
non-renewal at least one hundred eighty (180) days prior to the expiration of the then-current term.

H: ARTICLE 6. FEES

6.1 Fees. Customer shall pay the Fees set forth in Exhibit B and in each Statement of Work. Kestrel may
adjust rates annually on each anniversary of the Effective Date by an amount not to exceed the
percentage change in the Producer Price Index for General Freight Trucking during the prior twelve
(12) months.

6.2 Fuel Surcharge. Transportation Fees are subject to the fuel surcharge set forth in Exhibit B,
calculated weekly by reference to the U.S. Energy Information Administration national diesel average.

H: ARTICLE 7. INVOICING AND PAYMENT

7.1 Invoices. Kestrel shall invoice Customer monthly in arrears. Each invoice shall set forth in
reasonable detail the Services performed and the Fees charged.

7.2 Payment. Customer shall pay all undisputed amounts within forty-five (45) days after receipt of a
proper invoice. Undisputed amounts not paid when due shall accrue interest at the rate of one percent
(1%) per month, or the highest rate permitted by law, if lower.

7.3 Invoice Disputes. Customer may withhold payment of any amount it disputes in good faith by
delivering Notice to Kestrel, on or before the payment due date, describing the basis for the dispute
in reasonable detail. The parties shall seek to resolve any such dispute through the escalation
procedure in Section 7.4. Customer's good faith withholding of disputed amounts shall not constitute a
breach of this Agreement.

7.4 Escalation. Any dispute not resolved by the account managers within fifteen (15) Business Days
shall be escalated to the parties' respective Vice Presidents of Operations, and, if not resolved
within a further fifteen (15) Business Days, to their respective Chief Financial Officers.

H: ARTICLE 8. TERMINATION

8.1 Termination for Cause. Either party may terminate this Agreement upon Notice if the other party
materially breaches this Agreement and such breach remains uncured thirty (30) days after Notice of
the breach, provided that the cure period for non-payment of undisputed Fees shall be ten (10)
Business Days.

8.2 Insolvency. Either party may terminate this Agreement immediately upon Notice if the other party
becomes insolvent, makes a general assignment for the benefit of creditors, or becomes the subject of
any voluntary or involuntary bankruptcy proceeding that is not dismissed within sixty (60) days.

8.3 Effect of Termination. Upon expiration or termination of this Agreement, (a) Kestrel shall
cooperate in the orderly transition of the Services to Customer or its designee for a period of up to
ninety (90) days at the then-current rates, and (b) Kestrel shall release all Customer inventory held
at the Columbus DC upon payment of all undisputed Fees then due.

H: ARTICLE 9. ASSIGNMENT; CHANGE OF CONTROL

9.1 Assignment. Customer shall not assign, transfer or delegate any of its rights or obligations under
this Agreement without the prior written consent of Kestrel. Kestrel may assign this Agreement to any
of its Affiliates upon Notice to Customer. Any purported assignment in violation of this Section 9.1
shall be null and void.

9.2 Change of Control. In the event Customer undergoes a Change of Control, Kestrel may terminate this
Agreement upon thirty (30) days' prior written notice to Customer, which notice may be given at any
time within one hundred eighty (180) days after Kestrel first receives written notice of the
consummation of such Change of Control.

9.3 Change of Control Termination Fee. If Kestrel terminates this Agreement pursuant to Section 9.2,
Customer shall pay Kestrel a termination fee equal to eighteen (18) months' Average Monthly Fees (the
"CoC Termination Fee"), payable within thirty (30) days after the effective date of termination. The
parties acknowledge that the CoC Termination Fee is a reasonable estimate of Kestrel's unrecovered
investment in dedicated facilities, equipment and personnel and is not a penalty.

9.4 Notice of Change of Control. Customer shall give Kestrel written notice of any Change of Control
not later than ten (10) Business Days after the consummation thereof.

9.5 Successors. Subject to this Article 9, this Agreement shall be binding upon and inure to the
benefit of the parties and their respective successors and permitted assigns.

H: ARTICLE 10. CONFIDENTIALITY

10.1 Confidential Information. Each party shall hold in confidence all non-public information
disclosed by the other party in connection with this Agreement ("Confidential Information"), shall use
such Confidential Information solely to perform or receive the Services, and shall not disclose it
to any third party other than its employees, contractors and advisors who have a need to know and are
bound by obligations of confidentiality no less protective than those herein.

10.2 Exclusions. Confidential Information does not include information that (a) is or becomes
generally available to the public other than through a breach of this Agreement; (b) was known to the
receiving party prior to disclosure; (c) is received from a third party without restriction; or (d)
is independently developed without use of the disclosing party's Confidential Information.

H: ARTICLE 11. INDEMNIFICATION; LIMITATION OF LIABILITY

11.1 Indemnification by Kestrel. Kestrel shall indemnify, defend and hold harmless Customer and its
Affiliates from and against all losses arising out of (a) loss of or damage to Customer goods while in
Kestrel's care, custody or control, (b) Kestrel's gross negligence or willful misconduct, or (c)
Kestrel's violation of applicable law.

11.2 Limitation of Liability. EXCEPT FOR A PARTY'S INDEMNIFICATION OBLIGATIONS, BREACH OF ARTICLE 10
OR PAYMENT OBLIGATIONS (INCLUDING THE COC TERMINATION FEE), IN NO EVENT SHALL EITHER PARTY'S AGGREGATE
LIABILITY UNDER THIS AGREEMENT EXCEED THE FEES PAID OR PAYABLE IN THE TWELVE (12) MONTHS PRECEDING THE
EVENT GIVING RISE TO THE CLAIM.
{general_provisions(12, KESTREL, "Kestrel", KESTREL_ADDR, "General Counsel",
                    HALCYON, "Customer", HALCYON_ADDR, "Chief Financial Officer",
                    law="Ohio", venue="the state and federal courts located in Montgomery County, Ohio")}

H: EXHIBIT B - FEE SCHEDULE (SUMMARY)

Warehousing (Columbus DC): $38.50 per pallet position per month; minimum 4,200 pallet positions.
Inbound handling: $14.25 per pallet. Outbound fulfillment: $6.10 per order line. Dedicated
transportation: per the lane rate card attached as Schedule B-1. Estimated annual Fees based on
Customer's forecast volumes: $6,200,000 (the "Annual Volume Estimate"). The Annual Volume Estimate is
provided for planning purposes only and does not constitute a minimum purchase commitment.
{signatures("IN WITNESS WHEREOF, the parties have executed this Master Services Agreement as of the Effective Date.",
            [(KESTREL, "Robert L. Haskins", "Chief Commercial Officer"),
             (HALCYON, "Dana Whitmore", "President and Chief Executive Officer")])}
"""
    save_docx("02-commercial/kestrel-master-services-agreement.docx", body)


def kestrel_supply() -> None:
    body = f"""
T: AMENDED AND RESTATED SUPPLY AGREEMENT

C: Version 4 - Executed - 4 May 2027 (supersedes Version 3 in its entirety)

C: between {HALCYON} and {KESTREL}

This AMENDED AND RESTATED SUPPLY AGREEMENT (this "Agreement") is made and entered into as of 4 May 2027
(the "Restatement Date") by and between {HALCYON}, a Delaware corporation ("Supplier"), and
{KESTREL}, a Texas corporation ("Buyer").

H: RECITALS

WHEREAS, Supplier and Buyer are parties to that certain Supply Agreement dated as of June 1, 2024, as
amended and restated from time to time, the most recent version of which was designated "Version 3"
("Version 3");

WHEREAS, Buyer incorporates precision linear actuators, servo drives and related motion-control
components manufactured by Supplier into automated sortation and storage-and-retrieval systems that
Buyer operates in its distribution centers; and

WHEREAS, the parties desire to amend and restate Version 3 in its entirety on the terms set forth in
this Agreement, which is designated "Version 4."

NOW, THEREFORE, in consideration of the premises and the mutual covenants herein, the parties agree as
follows:

H: ARTICLE 1. DEFINITIONS

1.1 "Affiliate" means, with respect to a party, any entity that directly or indirectly controls, is
controlled by or is under common control with such party.

1.2 "Change of Control" means, with respect to a party, (a) the acquisition by any Person, directly or
indirectly, of more than fifty percent (50%) of the voting equity of such party, whether by stock
purchase, merger, consolidation or otherwise; (b) a merger or consolidation of such party following
which the equity holders of such party immediately prior thereto do not hold a majority of the voting
power of the surviving entity; or (c) the sale of all or substantially all of the assets of such party
or of the business unit that performs this Agreement.

1.3 "Products" means the products identified in Schedule 1, as updated by the parties in writing from
time to time.

1.4 "Purchase Order" means a written or electronic order for Products issued by Buyer to Supplier in
accordance with Article 3.

1.5 "Specifications" means the technical specifications for each Product set forth or referenced in
Schedule 2.

1.6 "Person" means any individual, corporation, partnership, limited liability company, trust or other
entity.

H: ARTICLE 2. SUPPLY AND PURCHASE

2.1 Supply. During the Term, Supplier shall manufacture and sell to Buyer, and Buyer shall purchase from
Supplier, the Products in the quantities set forth in Purchase Orders accepted in accordance with this
Agreement.

2.2 Minimum Purchase Commitment. Buyer shall purchase Products having an aggregate net invoice value of
not less than $4,500,000 in each Contract Year. If Buyer fails to meet the minimum purchase commitment
in any Contract Year, Buyer shall pay Supplier the shortfall multiplied by twenty percent (20%) within
sixty (60) days after the end of such Contract Year.

2.3 Capacity Reservation. Supplier shall reserve manufacturing capacity sufficient to produce one
hundred twenty percent (120%) of Buyer's most recent twelve-month rolling forecast.

H: ARTICLE 3. ORDERS AND FORECASTS

3.1 Forecasts. Buyer shall provide Supplier with a non-binding twelve-month rolling forecast on or before
the tenth (10th) day of each calendar month. The first three (3) months of each forecast shall be
firm.

3.2 Purchase Orders. Supplier shall accept or reject each Purchase Order within five (5) Business Days
after receipt. Supplier may reject a Purchase Order only if it exceeds one hundred twenty percent
(120%) of the applicable firm forecast.

H: ARTICLE 4. PRICE AND PAYMENT

4.1 Prices. The prices for the Products are set forth in Schedule 1 and are fixed through December 31,
2027. Thereafter, prices may be adjusted once per Contract Year upon ninety (90) days' Notice, by an
amount not to exceed the lesser of four percent (4%) and the documented increase in Supplier's cost of
raw materials.

4.2 Payment. Buyer shall pay each invoice within forty-five (45) days after the date of invoice.
Buyer shall not set off any amount owed by Supplier or its Affiliates under any other agreement
(including the Master Services Agreement between the parties dated as of March 1, 2023) against amounts
due under this Agreement.

H: ARTICLE 5. DELIVERY; TITLE; RISK OF LOSS

5.1 Delivery. Supplier shall deliver Products FCA (Incoterms 2020) Supplier's facility at 5100 Webster
Street, Dayton, Ohio.

5.2 Title and Risk. Title to and risk of loss of the Products shall pass to Buyer upon delivery to
Buyer's designated carrier.

H: ARTICLE 6. QUALITY; INSPECTION

6.1 Quality System. Supplier shall maintain a quality management system certified to ISO 9001:2015 and
shall notify Buyer within five (5) Business Days of any lapse in certification.

6.2 Inspection. Buyer may inspect Products within thirty (30) days after delivery and reject any
nonconforming Products by Notice to Supplier.

H: ARTICLE 7. WARRANTIES

7.1 Product Warranty. Supplier warrants that for a period of twenty-four (24) months from delivery the
Products shall conform to the Specifications and be free from defects in materials and workmanship.

7.2 Remedies. Supplier shall, at its option, repair or replace any nonconforming Product or refund the
purchase price thereof.

7.3 Disclaimer. EXCEPT AS SET FORTH IN THIS ARTICLE 7, SUPPLIER MAKES NO WARRANTIES, EXPRESS OR
IMPLIED, INCLUDING ANY IMPLIED WARRANTY OF MERCHANTABILITY OR FITNESS FOR A PARTICULAR PURPOSE.

H: ARTICLE 8. INTELLECTUAL PROPERTY

8.1 Ownership. As between the parties, Supplier retains all right, title and interest in and to the
Products, the Specifications and all related intellectual property.

8.2 Last-Time Buy. If Supplier elects to discontinue any Product, Supplier shall provide Buyer with not
less than twelve (12) months' Notice and an opportunity to place a last-time buy.

H: ARTICLE 9. TERM AND TERMINATION

9.1 Term. This Agreement continues until May 31, 2030 (the "Term"), unless earlier terminated in
accordance with this Agreement.

9.2 Termination for Breach. Either party may terminate this Agreement upon Notice if the other party
materially breaches this Agreement and fails to cure such breach within thirty (30) days after Notice.

H: ARTICLE 10. INDEMNIFICATION; LIMITATION OF LIABILITY

10.1 Indemnification. Supplier shall indemnify Buyer against third-party claims alleging that the
Products infringe any United States patent, copyright or trademark.

10.2 Limitation. IN NO EVENT SHALL EITHER PARTY BE LIABLE FOR ANY CONSEQUENTIAL, INDIRECT, INCIDENTAL
OR PUNITIVE DAMAGES, OR FOR LOST PROFITS, ARISING OUT OF THIS AGREEMENT.

H: ARTICLE 11. ASSIGNMENT; CHANGE OF CONTROL

11.1 Assignment. Neither party may assign this Agreement without the prior written consent of the other
party, except that either party may assign this Agreement to an Affiliate that assumes all of the
assigning party's obligations hereunder in writing.

11.2 Change of Control. Neither party shall undergo a Change of Control without the prior written
consent of the other party, which consent shall not be unreasonably withheld.

11.3 Remedy. Any Change of Control effected in breach of Section 11.2 shall constitute a material
breach of this Agreement that is not capable of cure, and the non-breaching party may terminate this
Agreement immediately upon Notice and exercise any other remedy available at law or in equity.

11.4 Request for Consent. A party requesting consent under Section 11.2 shall provide the other party
with the identity of the proposed acquirer and such other information as the other party may
reasonably request. The other party shall respond to a complete request within fifteen (15) Business
Days.
{general_provisions(12, HALCYON, "Supplier", HALCYON_ADDR, "General Counsel",
                    KESTREL, "Buyer", KESTREL_ADDR, "Vice President, Procurement")}

12.13 Supersession of Version 3. This Agreement amends, restates and supersedes Version 3 in its
entirety with effect from the Restatement Date. Purchase Orders issued under Version 3 and outstanding
on the Restatement Date shall be governed by this Agreement.
{signatures("IN WITNESS WHEREOF, the parties have executed this Amended and Restated Supply Agreement (Version 4) as of the Restatement Date.",
            [(HALCYON, "Dana Whitmore", "President and Chief Executive Officer"),
             (KESTREL, "Robert L. Haskins", "Chief Commercial Officer")])}
"""
    save_docx(
        "02-commercial/kestrel-supply-agreement.docx",
        body,
        header="Kestrel Supply Agreement - v4 - executed - 4 May 2027 (supersedes v3)",
    )


ORION = "Orion Industrial Supply, Inc."
ORION_ADDR = "700 West Lake Street, Suite 300, Chicago, Illinois 60661"


def orion() -> None:
    body = f"""
T: DISTRIBUTION AGREEMENT

C: {HALCYON} and {ORION}

C: Dated as of September 15, 2024

This DISTRIBUTION AGREEMENT (this "Agreement") is entered into as of September 15, 2024 (the
"Effective Date") by and between {HALCYON}, a Delaware corporation ("Supplier"), and {ORION}, an
Illinois corporation ("Distributor").

H: RECITALS

WHEREAS, Supplier designs and manufactures precision motion-control components, including linear
stages, rotary actuators, servo drives and motion controllers; and

WHEREAS, Distributor is engaged in the distribution of industrial automation products and desires to
purchase Supplier's products for resale to customers located in the Territory, on the terms set forth
herein.

NOW, THEREFORE, the parties agree as follows:

H: ARTICLE 1. DEFINITIONS

1.1 "Affiliate" means, with respect to any Person, any other Person that directly or indirectly
controls, is controlled by or is under common control with such Person, whether now existing or
hereafter formed or acquired.

1.2 "Customer" means any Person located in the Territory that purchases Products from Distributor for
its own use and not for resale.

1.3 "Products" means the products listed in Exhibit A, as amended by Supplier from time to time upon
sixty (60) days' Notice.

1.4 "Territory" means the States of Illinois, Indiana, Michigan, Minnesota, Ohio and Wisconsin.

1.5 "Person" means any individual, corporation, partnership, limited liability company, trust,
governmental authority or other entity.

1.6 "Business Day" means any day other than a Saturday, Sunday or U.S. federal holiday.

H: ARTICLE 2. APPOINTMENT

2.1 Appointment. Supplier hereby appoints Distributor as its exclusive distributor of the Products to
Customers in the Territory, and Distributor accepts such appointment, subject to the terms of this
Agreement.

2.2 Exclusivity. During the Term, Supplier shall not, and shall cause its Affiliates not to, appoint
any other distributor, reseller or sales agent for the Products or any products competitive with the
Products in the Territory, or sell such products directly to Customers in the Territory other than
House Accounts.

2.3 House Accounts. Supplier reserves the right to sell Products directly to the accounts listed in
Exhibit B (the "House Accounts"), including Northwind Automation Corp. and its Affiliates.

2.4 Distributor Covenants. Distributor shall use commercially reasonable efforts to promote and sell
the Products in the Territory and shall maintain a trained sales and applications engineering staff of
not fewer than six (6) full-time employees dedicated to motion-control products.

H: ARTICLE 3. MINIMUM PURCHASE REQUIREMENTS

3.1 Annual Minimums. Distributor shall purchase Products having an aggregate net price of not less than
$3,000,000 in each Contract Year. If Distributor fails to satisfy the annual minimum in any Contract
Year, Supplier may, as its sole remedy, convert the appointment under Section 2.1 to a non-exclusive
appointment upon Notice.

H: ARTICLE 4. ORDERS; PRICING; PAYMENT

4.1 Orders. Distributor shall purchase Products by issuing purchase orders to Supplier. Each purchase
order is subject to acceptance by Supplier.

4.2 Prices. Distributor shall pay the prices set forth in Supplier's then-current distributor price
list less the discount set forth in Exhibit C. Supplier may change its price list upon sixty (60) days'
Notice.

4.3 Payment. Payment is due within thirty (30) days after the date of invoice. Late payments shall bear
interest at the rate of one and one-half percent (1.5%) per month.

4.4 Resale Prices. Distributor is free to determine its resale prices.

H: ARTICLE 5. SHIPMENT AND DELIVERY

5.1 Shipment. Supplier shall ship Products FCA Supplier's facility, Dayton, Ohio. Title and risk of loss
pass to Distributor upon delivery to the carrier.

H: ARTICLE 6. TRADEMARKS

6.1 License. Supplier grants Distributor a non-exclusive, non-transferable license during the Term to use
Supplier's trademarks in the Territory solely in connection with the marketing and sale of the
Products, in accordance with Supplier's brand guidelines.

6.2 Ownership. All goodwill arising from Distributor's use of Supplier's trademarks inures to the
benefit of Supplier.

H: ARTICLE 7. WARRANTY

7.1 Product Warranty. Supplier warrants to Distributor that the Products will be free from defects in
materials and workmanship for eighteen (18) months after shipment. Distributor shall pass through this
warranty to Customers and shall make no other warranty on Supplier's behalf.

H: ARTICLE 8. TERM AND TERMINATION

8.1 Term. The initial term of this Agreement is five (5) years from the Effective Date (the "Term"),
renewable by mutual written agreement.

8.2 Termination for Cause. Either party may terminate this Agreement upon Notice if the other party
materially breaches this Agreement and fails to cure within thirty (30) days after Notice.

8.3 Effect of Termination. Upon termination, Supplier may, at its option, repurchase Distributor's
inventory of Products at Distributor's net landed cost.

H: ARTICLE 9. CONFIDENTIALITY

9.1 Each party shall keep confidential all non-public information received from the other party and
shall use such information solely for purposes of this Agreement.

H: ARTICLE 10. INDEMNIFICATION

10.1 Supplier shall defend and indemnify Distributor against third-party claims that the Products
infringe any United States patent or trademark. Distributor shall defend and indemnify Supplier against
claims arising from Distributor's unauthorized representations or warranties.

H: ARTICLE 11. LIMITATION OF LIABILITY

11.1 EXCEPT FOR INDEMNIFICATION OBLIGATIONS, NEITHER PARTY SHALL BE LIABLE FOR ANY INDIRECT, SPECIAL
OR CONSEQUENTIAL DAMAGES, AND EACH PARTY'S AGGREGATE LIABILITY SHALL NOT EXCEED THE AMOUNTS PAID BY
DISTRIBUTOR IN THE TWELVE (12) MONTHS PRECEDING THE CLAIM.

H: ARTICLE 12. ASSIGNMENT

12.1 No Assignment. Neither party may assign, delegate or otherwise transfer this Agreement or any of
its rights or obligations hereunder, whether voluntarily, involuntarily, by operation of law or
otherwise, without the prior written consent of the other party.

12.2 Void Transfers. Any purported assignment, delegation or transfer in violation of this Article 12
shall be null and void.

12.3 Successors and Assigns. Subject to the foregoing, this Agreement shall be binding upon and inure to
the benefit of the parties and their respective successors and permitted assigns.
{general_provisions(13, HALCYON, "Supplier", HALCYON_ADDR, "General Counsel",
                    ORION, "Distributor", ORION_ADDR, "President")}
{signatures("IN WITNESS WHEREOF, the parties have executed this Distribution Agreement as of the Effective Date.",
            [(HALCYON, "Marcus Ellery", "Chief Operating Officer"),
             (ORION, "Theresa Kowalczyk", "President")])}
"""
    save_docx("02-commercial/orion-distribution-agreement.docx", body)


VANTAGE = "Vantage Enterprise Systems, Inc."
VANTAGE_ADDR = "1 Vantage Way, Austin, Texas 78759"


def vantage() -> None:
    body = f"""
T: ENTERPRISE SOFTWARE LICENSE AGREEMENT

C: Vantage ERP Enterprise Edition

C: Agreement No. VES-ELA-20931

This ENTERPRISE SOFTWARE LICENSE AGREEMENT (this "Agreement") is entered into as of January 1, 2025 (the
"Effective Date") between {VANTAGE}, a Delaware corporation ("Licensor"), and {HALCYON}, a Delaware
corporation ("Licensee").

H: 1. DEFINITIONS

1.1 "Authorized Users" means employees and individual contractors of Licensee who are authorized by
Licensee to access the Software, up to the number of named users set forth in the Order Form.

1.2 "Business Day" means any day other than a Saturday, Sunday or U.S. federal holiday.

1.3 "Change of Control" means (a) any transaction or series of related transactions in which any Person
or group acquires, directly or indirectly, beneficial ownership of more than fifty percent (50%) of the
voting securities of Licensee; (b) any merger, consolidation or reorganization of Licensee in which
Licensee's stockholders immediately prior thereto own less than fifty percent (50%) of the voting power
of the surviving entity; or (c) a sale of all or substantially all of Licensee's assets.

1.4 "Documentation" means Licensor's user manuals, technical guides and release notes for the Software.

1.5 "Order Form" means each ordering document executed by the parties that references this Agreement.

1.6 "Software" means the Vantage ERP Enterprise Edition modules identified in the Order Form, including
manufacturing execution, supply chain planning, financials, and quality management modules, together
with all updates and upgrades provided under Support.

1.7 "Support" means the maintenance and support services described in Exhibit A.

1.8 "Licensee Data" means all data entered into the Software by or on behalf of Licensee.

H: 2. LICENSE GRANT

2.1 License. Subject to the terms of this Agreement and payment of the applicable fees, Licensor grants
to Licensee a non-exclusive, non-transferable, non-sublicensable license during the Subscription Term
to install and use the Software solely for Licensee's internal business operations, by Authorized
Users, at the sites listed in the Order Form.

2.2 Restrictions. Licensee shall not (a) copy the Software except for backup purposes, (b) modify,
reverse engineer, decompile or disassemble the Software, (c) use the Software to provide service bureau
or time-sharing services to third parties, or (d) permit any Affiliate or third party that is not an
Authorized User to access the Software.

2.3 Affiliates. Use of the Software by or for the benefit of any Affiliate of Licensee requires an
additional Order Form and payment of additional fees.

H: 3. FEES AND PAYMENT

3.1 Subscription Fees. Licensee shall pay the annual subscription fees set forth in the Order Form
($1,140,000 per year for the initial Subscription Term), annually in advance.

3.2 Implementation Services. Professional services for implementation and configuration are billed at
the rates set forth in the Order Form.

3.3 Taxes. Fees are exclusive of taxes. Licensee is responsible for all sales, use and similar taxes,
other than taxes on Licensor's net income.

H: 4. SUPPORT

4.1 Licensor shall provide Support in accordance with Exhibit A, including 24x7 Severity 1 response and
a target response time of one (1) hour for production-down incidents.

H: 5. AUDIT

5.1 Licensor may, upon thirty (30) days' notice and not more than once per calendar year, audit
Licensee's use of the Software. If an audit reveals under-licensing, Licensee shall promptly pay the
applicable fees at Licensor's then-current list prices.

H: 6. OWNERSHIP

6.1 The Software and Documentation are licensed, not sold. Licensor and its licensors retain all right,
title and interest in the Software and Documentation. Licensee retains all right, title and interest in
the Licensee Data.

H: 7. CONFIDENTIALITY

7.1 Each party shall protect the other party's confidential information with at least the same degree
of care it uses for its own confidential information, and in no event less than reasonable care.

H: 8. WARRANTIES

8.1 Licensor warrants that the Software will perform materially in accordance with the Documentation
for ninety (90) days after delivery. Licensee's exclusive remedy for breach of this warranty is
correction of the nonconformity or, if Licensor cannot correct it, termination and a refund of prepaid
fees for the affected Software.

H: 9. INDEMNIFICATION

9.1 Licensor shall defend Licensee against any third-party claim that the Software infringes any United
States patent, copyright or trademark, and shall pay damages finally awarded.

H: 10. LIMITATION OF LIABILITY

10.1 EXCEPT FOR INDEMNIFICATION OBLIGATIONS, EACH PARTY'S AGGREGATE LIABILITY SHALL NOT EXCEED THE FEES
PAID OR PAYABLE IN THE TWELVE (12) MONTHS PRECEDING THE CLAIM.

H: 11. DATA PROTECTION

11.1 Licensor shall maintain administrative, physical and technical safeguards for Licensee Data hosted
by Licensor consistent with SOC 2 Type II standards.

H: 12. TERM

12.1 The initial Subscription Term is five (5) years from the Effective Date and renews for successive
one-year terms unless either party gives notice of non-renewal at least ninety (90) days prior to the
end of the then-current term.

H: 13. TERMINATION

13.1 Termination for Breach. Either party may terminate this Agreement if the other party materially
breaches it and fails to cure within thirty (30) days after written notice.

13.2 Effect of Termination. Upon termination or expiration of this Agreement for any reason, all licenses
granted hereunder shall immediately terminate, Licensee shall cease all use of the Software, and
Licensor shall make Licensee Data available for export for a period of thirty (30) days.

H: 14. ASSIGNMENT; CHANGE OF CONTROL

14.1 Assignment. Licensee may not assign or transfer this Agreement, by operation of law or otherwise,
without Licensor's prior written consent.

14.2 Licensor Assignment. Licensor may assign this Agreement to a successor to all or substantially all
of its business.

14.3 Change of Control. This Agreement and all licenses granted hereunder shall terminate automatically
upon a Change of Control of Licensee unless Licensor has consented in writing to such Change of Control
prior to its consummation.

14.4 Notice. Licensee shall notify Licensor in writing no later than ten (10) Business Days after
execution of any definitive agreement providing for a Change of Control of Licensee. Licensor shall not
unreasonably withhold its consent under Section 14.3 if the acquirer (a) is not a competitor of
Licensor, (b) agrees in writing to be bound by this Agreement, and (c) pays any applicable transfer
fee under Licensor's then-current transfer policy.
{general_provisions(15, VANTAGE, "Licensor", VANTAGE_ADDR, "Legal Department",
                    HALCYON, "Licensee", HALCYON_ADDR, "Chief Information Officer",
                    law="New York", venue="the state and federal courts located in the Borough of Manhattan, New York, New York")}
{signatures("IN WITNESS WHEREOF, the parties have executed this Agreement as of the Effective Date.",
            [(VANTAGE, "Priya Natarajan", "Vice President, Contracts"),
             (HALCYON, "Gregory Ashby", "Chief Financial Officer")])}
"""
    save_docx("02-commercial/vantage-software-license.docx", body)


NORTHWIND = "Northwind Automation Corp."
NORTHWIND_ADDR = "3100 Crooks Road, Troy, Michigan 48084"


def northwind() -> None:
    body = f"""
T: MASTER PURCHASE AGREEMENT

C: {NORTHWIND} and {HALCYON}

C: Dated as of January 1, 2024

This MASTER PURCHASE AGREEMENT (this "Agreement") is entered into as of January 1, 2024 (the
"Effective Date") by and between {NORTHWIND}, a Michigan corporation ("Customer"), and {HALCYON}, a
Delaware corporation ("Supplier").

H: RECITALS

WHEREAS, Customer designs and builds robotic work cells and automated assembly systems for the
automotive, aerospace and electronics industries; and

WHEREAS, Customer desires to purchase from Supplier, and Supplier desires to sell to Customer,
precision motion-control components for incorporation into Customer's systems.

NOW, THEREFORE, the parties agree as follows:

H: ARTICLE 1. DEFINITIONS

1.1 "Affiliate" means any entity that directly or indirectly controls, is controlled by, or is under
common control with a party.

1.2 "Change of Control" means (a) the acquisition by any Person of more than fifty percent (50%) of the
voting equity of Supplier, (b) any merger or consolidation of Supplier after which Supplier's
equityholders hold less than a majority of the voting power of the surviving entity, or (c) the sale of
all or substantially all of Supplier's assets.

1.3 "Competitor" means any of the following Persons and their respective Affiliates and successors:
Rexford Motion Technologies, Inc.; Kollberg Automation AG; Tanaka Servo Industries Co., Ltd.;
Parrish-Hale Robotics, Inc.; and Sentinel Integrated Systems LLC; and any other Person that derives
more than twenty-five percent (25%) of its consolidated annual revenue from the design or manufacture
of industrial robotic work cells.

1.4 "Goods" means the products described in Schedule A and any other goods ordered by Customer under a
Release.

1.5 "Release" means a purchase order or schedule release issued by Customer under this Agreement.

1.6 "Person" means any individual, corporation, partnership, limited liability company or other entity.

H: ARTICLE 2. PURCHASE AND SALE

2.1 Customer may purchase Goods from Supplier by issuing Releases. Supplier shall accept all Releases
that are consistent with Customer's most recent forecast.

2.2 Customer is not obligated to purchase any minimum quantity of Goods except as set forth in an
accepted Release.

H: ARTICLE 3. PRICE

3.1 Prices are set forth in Schedule A and are firm through December 31, 2026. Supplier shall provide
Customer an annual productivity reduction of two percent (2%) effective each January 1 thereafter.

3.2 Most Favored Customer. Supplier represents that the prices charged to Customer are no less favorable
than those charged to any other customer purchasing comparable volumes of comparable Goods.

H: ARTICLE 4. DELIVERY

4.1 Supplier shall deliver Goods DDP Customer's facilities in Troy, Michigan and Greenville, South
Carolina. Time is of the essence with respect to delivery.

4.2 If Supplier fails to deliver on time, Supplier shall pay for expedited freight and any documented
line-down costs incurred by Customer.

H: ARTICLE 5. QUALITY AND WARRANTY

5.1 Supplier shall comply with Customer's Supplier Quality Manual, as updated from time to time.

5.2 Supplier warrants that the Goods shall be merchantable, free from defects in design, materials and
workmanship, and conform to the applicable specifications for thirty-six (36) months after delivery.

H: ARTICLE 6. PAYMENT

6.1 Customer shall pay undisputed invoices within sixty (60) days after receipt.

H: ARTICLE 7. CONFIDENTIALITY

7.1 Supplier shall hold Customer's specifications, drawings and forecasts in strict confidence and shall
not use them except to perform this Agreement.

H: ARTICLE 8. INDEMNIFICATION

8.1 Supplier shall defend and indemnify Customer from and against all claims arising from defects in the
Goods, Supplier's breach of warranty, or infringement of third-party intellectual property rights by
the Goods.

H: ARTICLE 9. INSURANCE

9.1 Supplier shall maintain commercial general liability insurance, including products liability, with
limits of not less than $10,000,000 per occurrence.

H: ARTICLE 10. TOOLING

10.1 All tooling purchased by Customer is Customer's property, shall be marked accordingly, and shall be
returned to Customer upon request.

H: ARTICLE 11. COMPLIANCE

11.1 Supplier shall comply with all applicable laws, including export control and conflict minerals
reporting requirements.

H: ARTICLE 12. BUSINESS CONTINUITY

12.1 Supplier shall maintain a business continuity plan and a minimum of four (4) weeks of finished
goods safety stock for all Goods designated as critical in Schedule A.

H: ARTICLE 13. AUDIT

13.1 Customer may audit Supplier's facilities and records relating to the Goods upon ten (10) Business
Days' notice.

H: ARTICLE 14. TERM

14.1 This Agreement commences on the Effective Date and continues through December 31, 2028, and
thereafter renews for successive one-year periods unless either party gives notice of non-renewal at
least one hundred eighty (180) days in advance.

H: ARTICLE 15. TERMINATION

15.1 Termination for Breach. Customer may terminate this Agreement or any Release upon notice if
Supplier breaches this Agreement and fails to cure within thirty (30) days.

15.2 Insolvency. Customer may terminate immediately if Supplier becomes insolvent.

15.3 Transition Support. Upon any termination, Supplier shall continue to supply Goods for up to twelve
(12) months at the then-current prices to support Customer's transition to an alternate source.

15.4 Change of Control Involving a Competitor. If Supplier undergoes a Change of Control in which a
Competitor acquires control of Supplier, Customer may terminate this Agreement for convenience upon
ninety (90) days' prior written notice to Supplier, without liability other than payment for Goods
delivered prior to the effective date of termination. Supplier shall notify Customer within ten (10)
days after any Change of Control.

15.5 No Other Change of Control Rights. Except as set forth in Section 15.4, a Change of Control of
Supplier shall not, by itself, give rise to any right of Customer to terminate or modify this
Agreement.

H: ARTICLE 16. ASSIGNMENT

16.1 Supplier may not assign or delegate this Agreement without Customer's prior written consent.
Customer may assign this Agreement to any Affiliate or to a successor to its business.
{general_provisions(17, NORTHWIND, "Customer", NORTHWIND_ADDR, "Director, Global Purchasing",
                    HALCYON, "Supplier", HALCYON_ADDR, "Chief Executive Officer",
                    law="Michigan", venue="the state and federal courts located in Oakland County, Michigan")}
{signatures("IN WITNESS WHEREOF, the parties have executed this Master Purchase Agreement as of the Effective Date.",
            [(NORTHWIND, "Laura Brennan-Okafor", "Vice President, Global Purchasing"),
             (HALCYON, "Dana Whitmore", "President and Chief Executive Officer")])}
"""
    save_docx("02-commercial/northwind-customer-agreement.docx", body)


BRIGHTLINE = "Brightline Technical Sales LLC"
BRIGHTLINE_ADDR = "4210 Peachtree Industrial Boulevard, Norcross, Georgia 30071"


def brightline() -> None:
    body = f"""
T: RESELLER AGREEMENT

C: {HALCYON} and {BRIGHTLINE}

C: Dated as of April 1, 2025

This RESELLER AGREEMENT (this "Agreement") is entered into as of April 1, 2025 (the "Effective Date") by
and between {HALCYON}, a Delaware corporation ("Company"), and {BRIGHTLINE}, a Georgia limited
liability company ("Reseller").

H: ARTICLE 1. DEFINITIONS

1.1 "Products" means the Company products listed in Exhibit A.

1.2 "Territory" means the States of Alabama, Florida, Georgia, North Carolina, South Carolina and
Tennessee.

1.3 "End User" means a Person that acquires Products from Reseller for its own internal use.

1.4 "Business Day" means any day other than a Saturday, Sunday or U.S. federal holiday.

1.5 "Person" means any individual, corporation, partnership, limited liability company or other entity.

H: ARTICLE 2. APPOINTMENT

2.1 Non-Exclusive Appointment. Company appoints Reseller as a non-exclusive authorized reseller of the
Products to End Users in the Territory. Company reserves the right to appoint other resellers and to
sell directly in the Territory.

2.2 No Sub-Resellers. Reseller shall not appoint sub-resellers or agents without Company's prior
written consent.

H: ARTICLE 3. RESELLER OBLIGATIONS

3.1 Reseller shall (a) use commercially reasonable efforts to market the Products in the Territory;
(b) maintain at least two (2) Company-certified sales engineers; (c) provide first-line technical
support to End Users; and (d) provide Company with quarterly point-of-sale reports.

3.2 Reseller shall comply with all applicable laws, including the Foreign Corrupt Practices Act and
United States export control laws.

H: ARTICLE 4. PRICING AND PAYMENT

4.1 Reseller shall purchase Products at Company's then-current list price less a discount of
twenty-two percent (22%).

4.2 Payment is due net thirty (30) days from invoice date.

H: ARTICLE 5. ORDERS AND DELIVERY

5.1 Orders are subject to acceptance by Company. Products are shipped FCA Company's facility, Dayton,
Ohio.

H: ARTICLE 6. TRADEMARKS

6.1 Company grants Reseller a limited, non-exclusive, non-transferable license to use Company's
trademarks in the Territory solely to advertise and resell the Products.

H: ARTICLE 7. WARRANTY

7.1 Company provides its standard limited warranty to End Users. Reseller shall make no representations
or warranties concerning the Products beyond those in Company's standard limited warranty.

H: ARTICLE 8. TERM AND TERMINATION

8.1 Term. This Agreement continues for three (3) years from the Effective Date and renews automatically
for successive one-year terms unless either party gives sixty (60) days' notice of non-renewal.

8.2 Termination for Convenience. Either party may terminate this Agreement for convenience upon one
hundred twenty (120) days' notice.

8.3 Termination for Cause. Either party may terminate this Agreement upon thirty (30) days' notice for
material breach that remains uncured at the end of such period.

H: ARTICLE 9. LIMITATION OF LIABILITY

9.1 NEITHER PARTY SHALL BE LIABLE FOR ANY INDIRECT OR CONSEQUENTIAL DAMAGES. COMPANY'S AGGREGATE
LIABILITY SHALL NOT EXCEED THE AMOUNTS PAID BY RESELLER DURING THE TWELVE (12) MONTHS PRECEDING THE
CLAIM.

H: ARTICLE 10. ASSIGNMENT

10.1 Assignment by Reseller. Reseller shall not assign this Agreement or any rights hereunder without
the prior written consent of Company.

10.2 Assignment by Company. Company may not assign this Agreement without the prior written consent of
Reseller, which consent shall not be unreasonably withheld, conditioned or delayed; provided that
Company may assign this Agreement without consent to any Affiliate or to any successor to all or
substantially all of the business to which this Agreement relates.

10.3 Binding Effect. This Agreement is binding upon and inures to the benefit of the parties and their
respective successors and permitted assigns.
{general_provisions(11, HALCYON, "Company", HALCYON_ADDR, "General Counsel",
                    BRIGHTLINE, "Reseller", BRIGHTLINE_ADDR, "Managing Member",
                    law="Ohio", venue="the state and federal courts located in Montgomery County, Ohio")}
{signatures("IN WITNESS WHEREOF, the parties have executed this Reseller Agreement as of the Effective Date.",
            [(HALCYON, "Marcus Ellery", "Chief Operating Officer"),
             (BRIGHTLINE, "Derek Osei", "Managing Member")])}
"""
    save_docx("02-commercial/brightline-reseller-agreement.docx", body)


CASPIAN = "Caspian Robotics, Inc."
CASPIAN_ADDR = "85 Hartwell Avenue, Lexington, Massachusetts 02421"


def caspian() -> None:
    body = f"""
T: JOINT DEVELOPMENT AGREEMENT

C: {CASPIAN} and {HALCYON}

C: Project HELIX - Direct-Drive Rotary Actuator Platform

This JOINT DEVELOPMENT AGREEMENT (this "Agreement") is entered into as of July 1, 2025 (the "Effective
Date") by and between {CASPIAN}, a Delaware corporation ("Caspian"), and {HALCYON}, a Delaware
corporation ("Halcyon").

H: RECITALS

WHEREAS, Caspian designs collaborative robots and has expertise in embedded control software and
torque-sensing algorithms;

WHEREAS, Halcyon designs and manufactures precision motion-control hardware, including rotary
actuators and servo drives; and

WHEREAS, the parties wish to jointly develop a next-generation direct-drive rotary actuator platform
(the "Program") on the terms set forth herein.

NOW, THEREFORE, the parties agree as follows:

H: ARTICLE 1. DEFINITIONS

1.1 "Background IP" means all Intellectual Property owned or controlled by a party as of the Effective
Date or developed by a party outside the scope of the Program.

1.2 "Change of Control" means, with respect to Halcyon, (a) the acquisition by any Person or group,
directly or indirectly, of more than fifty percent (50%) of the voting equity of Halcyon or of any
parent entity that controls Halcyon; (b) any merger or consolidation involving Halcyon following which
the equityholders of Halcyon immediately prior thereto hold less than fifty percent (50%) of the voting
power of the surviving entity; or (c) the sale of all or substantially all of Halcyon's assets
relating to the Program.

1.3 "Fair Market Value" means the price at which the Joint Program IP would change hands between a
willing buyer and a willing seller, neither being under any compulsion to buy or sell and both having
reasonable knowledge of relevant facts, as determined in accordance with Section 13.4.

1.4 "Intellectual Property" means all patents, patent applications, inventions (whether or not
patentable), know-how, trade secrets, software, copyrights, mask works and other intellectual property
rights throughout the world.

1.5 "Joint Program IP" means all Intellectual Property conceived, reduced to practice or authored
jointly by one or more employees or contractors of each party in the performance of the Program.

1.6 "Sole Program IP" means all Intellectual Property conceived, reduced to practice or authored solely
by employees or contractors of one party in the performance of the Program.

1.7 "Steering Committee" has the meaning set forth in Section 3.1.

H: ARTICLE 2. THE PROGRAM

2.1 Development Plan. The parties shall conduct the Program in accordance with the development plan
attached as Exhibit A (the "Development Plan"), which sets forth the phases, deliverables, milestones
and responsibilities of each party.

2.2 Responsibilities. Halcyon shall be responsible for mechanical and electromagnetic design, prototype
manufacturing and reliability testing. Caspian shall be responsible for embedded firmware, torque
sensing and integration testing on Caspian robot platforms.

2.3 Diligence. Each party shall use commercially reasonable efforts to perform its responsibilities
under the Development Plan.

H: ARTICLE 3. GOVERNANCE

3.1 Steering Committee. The parties shall form a steering committee composed of three (3)
representatives of each party (the "Steering Committee") to oversee the Program.

3.2 Decisions. The Steering Committee shall make decisions by unanimous consent, with each party having
one vote. Deadlocks shall be escalated to the parties' respective Chief Executive Officers.

H: ARTICLE 4. COSTS

4.1 Each party shall bear its own costs of performing the Program, except that the parties shall share
equally the cost of third-party testing and certification set forth in the Development Plan.

H: ARTICLE 5. CONFIDENTIALITY

5.1 Each party shall maintain the other party's confidential information in confidence during the term
of this Agreement and for five (5) years thereafter, and trade secrets for so long as they remain trade
secrets under applicable law.

H: ARTICLE 6. INTELLECTUAL PROPERTY

6.1 Background IP. Each party retains all right, title and interest in and to its Background IP. Nothing
in this Agreement transfers ownership of any Background IP.

6.2 Sole Program IP. Each party shall own its Sole Program IP.

6.3 Joint Program IP. All Joint Program IP shall be owned jointly by the parties, each having an
undivided one-half interest therein, without any duty of accounting to the other party, except as
provided in Section 6.5 and Article 13.

6.4 Prosecution. The parties shall jointly decide whether to file patent applications for Joint Program
IP. The costs of prosecution and maintenance shall be shared equally.

6.5 Field Restrictions. Notwithstanding Section 6.3, neither party shall license Joint Program IP to any
third party for use in collaborative robots or industrial motion-control actuators without the prior
written consent of the other party.

6.6 License to Background IP. Each party grants the other a non-exclusive, royalty-free license under
its Background IP solely to the extent necessary to perform the Program.

H: ARTICLE 7. COMMERCIALIZATION

7.1 Following completion of the Program, Halcyon shall have the right to manufacture and sell actuator
products incorporating Joint Program IP, and Caspian shall have the right to incorporate such actuators
into Caspian robots. The parties shall negotiate in good faith a supply agreement under which Halcyon
supplies actuators to Caspian.

H: ARTICLE 8. WARRANTIES

8.1 Each party represents that it has the right to enter into this Agreement and to grant the rights
granted herein. EXCEPT AS SET FORTH IN THIS SECTION 8.1, ALL DELIVERABLES ARE PROVIDED "AS IS."

H: ARTICLE 9. INDEMNIFICATION

9.1 Each party shall indemnify the other against third-party claims arising from its gross negligence
or willful misconduct in the performance of the Program.

H: ARTICLE 10. LIMITATION OF LIABILITY

10.1 EXCEPT FOR BREACH OF ARTICLE 5 OR ARTICLE 6, NEITHER PARTY SHALL BE LIABLE FOR ANY INDIRECT,
SPECIAL OR CONSEQUENTIAL DAMAGES.

H: ARTICLE 11. TERM

11.1 This Agreement commences on the Effective Date and continues until the later of (a) June 30, 2028
and (b) completion of the Development Plan, unless earlier terminated.

H: ARTICLE 12. TERMINATION

12.1 Either party may terminate this Agreement for material breach not cured within sixty (60) days
after notice.

12.2 Articles 5, 6, 10 and 13 survive any termination or expiration of this Agreement.

H: ARTICLE 13. CHANGE OF CONTROL

13.1 Notice. Halcyon shall notify Caspian in writing within fifteen (15) days after the consummation of
any Change of Control of Halcyon.

13.2 Buy-Out Right. Upon a Change of Control of Halcyon, Caspian shall have the right, exercisable by
written notice delivered within ninety (90) days after receipt of the notice under Section 13.1, to
purchase all of Halcyon's right, title and interest in and to the Joint Program IP at Fair Market Value.

13.3 Effect of Buy-Out. Upon closing of a purchase under Section 13.2, (a) Caspian shall become the sole
owner of the Joint Program IP, (b) Halcyon shall receive a non-exclusive, non-transferable license
under the Joint Program IP solely to manufacture and sell actuator products commercially released by
Halcyon prior to the Change of Control, and (c) Halcyon's rights under Article 7 shall terminate.

13.4 Valuation. Fair Market Value shall be determined by an independent appraiser jointly selected by
the parties, or, failing agreement within twenty (20) days, by an appraiser selected by the American
Arbitration Association. The appraiser's determination shall be final and binding absent manifest
error. The costs of the appraiser shall be borne equally.

13.5 Termination Right. In addition to the rights under Section 13.2, Caspian may terminate this
Agreement upon thirty (30) days' notice following a Change of Control of Halcyon.
{general_provisions(14, CASPIAN, "Caspian", CASPIAN_ADDR, "Chief Legal Officer",
                    HALCYON, "Halcyon", HALCYON_ADDR, "Chief Technology Officer")}
{signatures("IN WITNESS WHEREOF, the parties have executed this Joint Development Agreement as of the Effective Date.",
            [(CASPIAN, "Elena Voss", "Chief Executive Officer"),
             (HALCYON, "Dana Whitmore", "President and Chief Executive Officer")])}
"""
    save_docx("02-commercial/caspian-joint-development-agreement.docx", body)


def build() -> None:
    kestrel_msa()
    kestrel_supply()
    orion()
    vantage()
    northwind()
    brightline()
    caspian()
