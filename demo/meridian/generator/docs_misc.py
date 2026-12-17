"""04-employment, 05-real-estate, 06-ip, 07-litigation, 08-regulatory (fictional)."""

from lib import HALCYON, HALCYON_ADDR, general_provisions, save_docx, signatures


def ceo_employment() -> None:
    body = f"""
T: EXECUTIVE EMPLOYMENT AGREEMENT

C: {HALCYON} and Dana Whitmore

C: Dated as of June 1, 2021

This EXECUTIVE EMPLOYMENT AGREEMENT (this "Agreement") is entered into as of June 1, 2021 (the
"Effective Date") by and between {HALCYON}, a Delaware corporation (the "Company"), and Dana Whitmore
(the "Executive").

H: 1. EMPLOYMENT; DUTIES

1.1 Position. The Company hereby employs the Executive as its President and Chief Executive Officer,
reporting to the Board of Directors of the Company (the "Board"). The Executive shall also serve as a
member of the Board for so long as she is Chief Executive Officer.

1.2 Duties. The Executive shall have the duties, authority and responsibilities customarily associated
with the position of chief executive officer of a company of similar size and nature, and such other
duties consistent with her position as the Board may assign from time to time.

1.3 Exclusive Service. The Executive shall devote substantially all of her business time and attention
to the business of the Company, provided that she may serve on up to two (2) outside boards of directors
of non-competing companies with the prior approval of the Board.

1.4 Location. The Executive's principal place of employment shall be the Company's headquarters in
Dayton, Ohio.

H: 2. TERM

2.1 The term of employment shall commence on the Effective Date and continue until terminated by either
party in accordance with Section 5 (the "Employment Period").

H: 3. COMPENSATION

3.1 Base Salary. The Company shall pay the Executive a base salary at the annual rate of $650,000 (as
increased from time to time, the "Base Salary"), payable in accordance with the Company's regular
payroll practices. The Base Salary shall be reviewed annually by the Compensation Committee.

3.2 Annual Bonus. The Executive shall be eligible to receive an annual cash bonus with a target
opportunity of one hundred percent (100%) of Base Salary (the "Target Bonus"), based upon achievement of
performance objectives established by the Compensation Committee.

3.3 Equity. The Executive shall be eligible to receive profits interests in Halcyon Holdings LLC
pursuant to the terms of the limited liability company agreement of Halcyon Holdings LLC and a separate
award agreement.

H: 4. BENEFITS

4.1 Benefit Plans. The Executive shall be entitled to participate in all employee benefit plans
maintained by the Company for its senior executives.

4.2 Vacation. The Executive shall be entitled to five (5) weeks of paid vacation per year.

4.3 Expenses. The Company shall reimburse the Executive for all reasonable business expenses incurred in
the performance of her duties in accordance with Company policy.

H: 5. TERMINATION OF EMPLOYMENT

5.1 Death or Disability. The Executive's employment shall terminate automatically upon her death, and the
Company may terminate her employment upon her Disability.

5.2 By the Company. The Company may terminate the Executive's employment for Cause or without Cause.

5.3 By the Executive. The Executive may terminate her employment for Good Reason or without Good Reason
upon thirty (30) days' written notice.

5.4 Definitions. For purposes of this Agreement:

(a) "Cause" means the Executive's (i) conviction of, or plea of nolo contendere to, a felony; (ii) willful
misconduct or gross negligence that is materially injurious to the Company; (iii) material breach of
this Agreement or of Section 8 that is not cured within thirty (30) days after written notice; or (iv)
willful failure to follow the lawful directives of the Board.

(b) "Good Reason" means, without the Executive's written consent, (i) a material diminution in the
Executive's title, authority, duties or responsibilities, including ceasing to be the chief executive
officer of the ultimate parent entity of the Company; (ii) a reduction in Base Salary or Target Bonus;
(iii) a relocation of the Executive's principal place of employment by more than fifty (50) miles; or
(iv) a material breach of this Agreement by the Company; provided that the Executive gives notice within
ninety (90) days after the initial occurrence and the Company fails to cure within thirty (30) days.

(c) "Change in Control" means (i) the acquisition by any Person, other than Summit Ridge Capital Partners
IV, L.P. or its Affiliates, of more than fifty percent (50%) of the voting equity of the Company or of
Halcyon Holdings LLC; (ii) a merger or consolidation of the Company after which the Company's
equityholders immediately prior thereto own less than fifty percent (50%) of the surviving entity; or
(iii) the sale of all or substantially all of the assets of the Company.

(d) "Qualifying Termination" means a termination of the Executive's employment by the Company without
Cause or by the Executive for Good Reason.

H: 6. SEVERANCE

6.1 Accrued Obligations. Upon any termination, the Company shall pay the Executive (a) earned but unpaid
Base Salary, (b) any earned but unpaid annual bonus for a completed fiscal year, (c) accrued but unused
vacation, and (d) unreimbursed business expenses (collectively, the "Accrued Obligations").

6.2 Qualifying Termination Not in Connection with a Change in Control. Upon a Qualifying Termination that
does not occur during the Protection Period, subject to Section 6.4, the Company shall (a) continue to
pay the Executive's Base Salary for twelve (12) months, and (b) pay the Company portion of COBRA premiums
for up to twelve (12) months.

6.3 Qualifying Termination in Connection with a Change in Control. If a Change in Control occurs and,
during the period beginning ninety (90) days before and ending twenty-four (24) months after such Change
in Control (the "Protection Period"), the Executive experiences a Qualifying Termination, then, subject
to Section 6.4, the Company shall pay the Executive a lump sum cash payment equal to two (2) times the
sum of (i) her Base Salary and (ii) her Target Bonus, together with a pro-rated Target Bonus for the
year of termination and twenty-four (24) months of COBRA premium payments, in lieu of the payments under
Section 6.2.

6.4 Release. The payments under Sections 6.2 and 6.3 are conditioned upon the Executive executing and not
revoking a general release of claims in favor of the Company within sixty (60) days after termination.

H: 7. EXCISE TAX GROSS-UP

7.1 Gross-Up Payment. If any payment or benefit received or to be received by the Executive in connection
with a Change in Control (whether pursuant to this Agreement or otherwise) would be subject to the excise
tax imposed by Section 4999 of the Internal Revenue Code of 1986, as amended (the "Code"), the Company
shall pay the Executive an additional amount (the "Gross-Up Payment") such that the net amount retained
by the Executive, after payment of all taxes on the Gross-Up Payment, equals the amount she would have
retained had no excise tax been imposed.

7.2 Determination. All determinations under this Section 7 shall be made by a nationally recognized
accounting firm selected by the Company and reasonably acceptable to the Executive (the "Accounting
Firm"), whose fees shall be borne by the Company. The Accounting Firm shall provide its calculations to
the Company and the Executive within fifteen (15) Business Days after the Change in Control.

7.3 No Cutback. The Company shall not reduce any payment or benefit to avoid the application of Section
280G of the Code, and the Company acknowledges that any such payments may not be deductible by the
Company.

H: 8. RESTRICTIVE COVENANTS

8.1 Confidentiality. The Executive shall not, during or after employment, disclose or use any
confidential information of the Company except in the performance of her duties.

8.2 Non-Competition. During employment and for twelve (12) months thereafter, the Executive shall not
engage in or provide services to any business that designs or manufactures precision motion-control
components in North America.

8.3 Non-Solicitation. During employment and for eighteen (18) months thereafter, the Executive shall not
solicit any employee, customer or supplier of the Company.

8.4 Remedies. The Executive acknowledges that a breach of this Section 8 would cause irreparable harm and
that the Company shall be entitled to injunctive relief in addition to any other remedy.

H: 9. SECTION 409A

9.1 This Agreement is intended to comply with, or be exempt from, Section 409A of the Code and shall be
interpreted accordingly. Each payment hereunder shall be treated as a separate payment. If the Executive
is a "specified employee," any payment of deferred compensation upon separation from service shall be
delayed until the first day of the seventh month after separation.

H: 10. MISCELLANEOUS

10.1 Assignment. This Agreement is personal to the Executive and may not be assigned by her. The Company
shall require any successor to all or substantially all of its business or assets to expressly assume
this Agreement.

10.2 Notices. Notices shall be delivered to the Company at {HALCYON_ADDR}, Attention: Chair of the
Compensation Committee, and to the Executive at her most recent home address on the Company's records.

10.3 Governing Law. This Agreement shall be governed by the laws of the State of Ohio.

10.4 Entire Agreement. This Agreement constitutes the entire agreement between the parties regarding its
subject matter and supersedes the offer letter dated April 26, 2021.

10.5 Amendment. This Agreement may be amended only by a writing signed by the Executive and an authorized
officer of the Company other than the Executive.

10.6 Counterparts. This Agreement may be executed in counterparts, including by electronic signature.

10.7 Withholding. The Company may withhold from any amounts payable hereunder all taxes required to be
withheld under applicable law.

10.8 Survival. Sections 6, 7, 8 and 9 survive termination of this Agreement.

IN WITNESS WHEREOF, the parties have executed this Agreement as of the Effective Date.

H: {HALCYON.upper()}

By: /s/ Charles Wen

Name: Charles Wen

Title: Chair of the Board

H: EXECUTIVE

/s/ Dana Whitmore

Dana Whitmore
"""
    save_docx("04-employment/ceo-employment-agreement.docx", body)


def retention_plan() -> None:
    body = f"""
T: HALCYON PRECISION SYSTEMS, INC.

C: KEY EMPLOYEE RETENTION PLAN

C: Effective December 1, 2026

H: 1. PURPOSE

1.1 {HALCYON} (the "Company") has adopted this Key Employee Retention Plan (the "Plan") to encourage
certain key employees to remain employed with the Company through the consummation of a Sale
Transaction and to reward them for their contributions to the Company's value.

H: 2. DEFINITIONS

2.1 "Board" means the Board of Directors of the Company.

2.2 "Closing" means the consummation of a Sale Transaction.

2.3 "Committee" means the Compensation Committee of the Board.

2.4 "Participant" means each employee of the Company designated by the Committee as a participant in the
Plan and listed on Schedule A, as amended from time to time.

2.5 "Retention Bonus" means the cash amount set forth opposite a Participant's name on Schedule A.

2.6 "Sale Transaction" means (a) the sale or transfer, in one transaction or a series of related
transactions, of more than fifty percent (50%) of the outstanding equity securities of the Company to
any Person that is not an Affiliate of Halcyon Holdings LLC; (b) a merger or consolidation of the Company
following which the equityholders of the Company immediately prior thereto own less than fifty percent
(50%) of the surviving entity; or (c) a sale of all or substantially all of the assets of the Company.

2.7 "Termination Date" means December 31, 2027.

H: 3. RETENTION BONUSES

3.1 Aggregate Pool. The aggregate amount of all Retention Bonuses under the Plan shall not exceed
$3,100,000.

3.2 Payment Upon Closing. Each Participant who remains continuously employed by the Company through the
Closing shall receive the full amount of such Participant's Retention Bonus in a single lump sum, less
applicable withholding, within five (5) business days after the Closing. Payment is not conditioned upon
any termination of employment or any service following the Closing.

3.3 Involuntary Termination Before Closing. If a Participant's employment is terminated by the Company
without Cause before the Closing and a Closing occurs within six (6) months thereafter, the Participant
shall receive the Retention Bonus within five (5) business days after the Closing.

3.4 Forfeiture. A Participant who resigns or is terminated for Cause before the Closing shall forfeit the
Retention Bonus. Forfeited amounts may be reallocated by the Committee to other Participants.

3.5 No Sale Transaction. If no Closing occurs on or before the Termination Date, the Plan shall terminate
and no Retention Bonuses shall be payable.

H: 4. SECTION 280G

4.1 Retention Bonuses may constitute "parachute payments" within the meaning of Section 280G of the
Internal Revenue Code. The Company shall use commercially reasonable efforts to seek stockholder approval
of such payments in a manner satisfying Treasury Regulation Section 1.280G-1, Q&A-7, to the extent
available. The Plan does not provide any gross-up for excise taxes.

4.2 Cooperation of Participants. As a condition of participation, each Participant who is a
"disqualified individual" within the meaning of Section 280G of the Internal Revenue Code shall, if
requested by the Company, execute a waiver of such Participant's right to receive the portion of any
payment that exceeds the safe harbor amount unless such portion is approved by the requisite
stockholder vote.

4.3 No Guarantee of Tax Treatment. The Company makes no representation that any Retention Bonus will be
deductible by the Company or exempt from the excise tax under Section 4999 of the Internal Revenue Code.

H: 5. ADMINISTRATION

5.1 The Committee shall administer the Plan and shall have full authority to interpret the Plan. All
determinations of the Committee shall be final and binding.

5.2 Obligations under the Plan are unfunded and unsecured obligations of the Company, payable from its
general assets. Any purchaser in a Sale Transaction shall cause the Company to pay the Retention Bonuses
in accordance with the Plan.

5.3 Definitions of Cause. For purposes of the Plan, "Cause" has the meaning given in the Participant's
employment agreement with the Company, if any, or, if none, means the Participant's (a) conviction of a
felony; (b) willful misconduct, fraud or dishonesty materially injurious to the Company; (c) material
violation of the Company's written policies; or (d) willful and continued failure to perform material
duties after written notice.

5.4 Participation Letters. Each Participant shall receive a participation letter setting forth the
amount of the Participant's Retention Bonus and shall acknowledge in writing the terms of the Plan,
including the confidentiality obligations in Section 7.4.

5.5 Claims Procedure. Any Participant who believes that he or she is entitled to a payment under the
Plan may submit a written claim to the Committee. The Committee shall respond within sixty (60) days. A
Participant whose claim is denied may request review within sixty (60) days after receipt of the
denial, and the Committee's decision on review shall be final.

H: 6. AMENDMENT AND TERMINATION

6.1 The Board may amend or terminate the Plan at any time before a definitive agreement for a Sale
Transaction is executed. After execution of such a definitive agreement, the Plan may not be amended in
any manner adverse to any Participant without such Participant's written consent.

H: 7. GENERAL

7.1 No Right to Employment. Nothing in the Plan confers upon any Participant a right to continued
employment. Employment remains at will.

7.2 Section 409A. Payments under the Plan are intended to be short-term deferrals exempt from Section
409A of the Internal Revenue Code.

7.3 Governing Law. The Plan shall be governed by the laws of the State of Ohio, to the extent not
preempted by federal law.

7.4 Confidentiality. Each Participant shall keep the existence and terms of the Plan, the amount of the
Participant's Retention Bonus and all information concerning any potential Sale Transaction strictly
confidential, except as required by law or as disclosed to the Participant's spouse, legal or tax
advisors. A material breach of this Section 7.4 shall result in forfeiture of the Retention Bonus.

7.5 Successors. The Plan shall be binding upon the Company and its successors and assigns, including any
purchaser in a Sale Transaction. The Company shall require any successor to all or substantially all of
its business or assets to assume the Plan expressly.

7.6 Withholding. The Company shall withhold from any payment under the Plan all federal, state and local
taxes required to be withheld.

7.7 No Duplication; Other Plans. Retention Bonuses are in addition to, and shall not reduce, any
severance or change in control benefits to which a Participant may be entitled under any employment
agreement or other plan of the Company, and shall not be taken into account as compensation under any
retirement or benefit plan of the Company.

7.8 Severability. If any provision of the Plan is held invalid or unenforceable, such invalidity shall
not affect the remaining provisions of the Plan.

7.9 Clawback. Retention Bonuses are not subject to recoupment except as required by applicable law.

H: SCHEDULE A - PARTICIPANTS AND RETENTION BONUSES

TABLE
Participant | Title | Retention Bonus
Marcus Ellery | Chief Operating Officer | $650,000
Gregory Ashby | Chief Financial Officer | $600,000
Priyanka Desai | Chief Technology Officer | $500,000
Owen Castellanos | VP, Manufacturing | $325,000
Rachel Imura | VP, Sales - North America | $300,000
Tobias Grant | Director, Advanced Engineering (Project HELIX lead) | $250,000
Alicia Monroe | Director, Supply Chain | $175,000
Samuel Whitaker | Controller | $150,000
Jin-Ho Park | Director, Quality | $150,000
Total | | $3,100,000
ENDTABLE

Adopted by the Board of Directors on November 12, 2026.

/s/ Gregory Ashby, Secretary
"""
    save_docx("04-employment/key-employee-retention-plan.docx", body)


LANDLORD = "Webster Street Industrial Partners LLC"
LANDLORD_ADDR = "One Dayton Centre, 1 South Main Street, Suite 1800, Dayton, Ohio 45402"


def lease() -> None:
    body = f"""
T: INDUSTRIAL LEASE AGREEMENT

C: 5100 Webster Street, Dayton, Ohio 45414

C: {LANDLORD}, Landlord, and {HALCYON}, Tenant

This INDUSTRIAL LEASE AGREEMENT (this "Lease") is made as of February 1, 2019 (the "Effective Date")
between {LANDLORD}, an Ohio limited liability company ("Landlord"), and {HALCYON}, a Delaware
corporation ("Tenant").

H: ARTICLE 1. BASIC LEASE PROVISIONS

1.1 Premises. The land and the approximately 212,000 rentable square foot manufacturing and warehouse
building located at 5100 Webster Street, Dayton, Ohio 45414, together with the parking areas and
improvements thereon (the "Premises").

1.2 Term. Fifteen (15) years, commencing April 1, 2019 (the "Commencement Date") and expiring March 31,
2034 (the "Expiration Date"), subject to two (2) renewal options of five (5) years each.

1.3 Base Rent. $7.85 per rentable square foot per year for the first Lease Year, increasing by two and
one-half percent (2.5%) on each anniversary of the Commencement Date.

1.4 Security Deposit. $500,000, which may be provided in the form of an irrevocable standby letter of
credit.

1.5 Permitted Use. Manufacturing, assembly, testing, warehousing and distribution of precision
motion-control components and related office use.

H: ARTICLE 2. RENT

2.1 Payment. Tenant shall pay Base Rent in equal monthly installments in advance on the first day of each
month.

2.2 Additional Rent. This is an absolutely net lease. Tenant shall pay all real estate taxes, insurance
premiums, utilities and costs of maintenance and repair of the Premises as Additional Rent.

2.3 Late Charge. Any installment of rent not paid within five (5) days after its due date shall bear a
late charge of five percent (5%) of the overdue amount.

H: ARTICLE 3. USE; COMPLIANCE WITH LAWS

3.1 Tenant shall use the Premises only for the Permitted Use and shall comply with all laws applicable
to Tenant's use and occupancy of the Premises.

3.2 Hazardous Materials. Tenant shall not use, store or dispose of Hazardous Materials at the Premises
except in the ordinary course of the Permitted Use and in compliance with Environmental Laws. Tenant
shall indemnify Landlord against all losses arising from Hazardous Materials introduced by Tenant.

H: ARTICLE 4. MAINTENANCE AND REPAIRS

4.1 Tenant shall, at its sole cost, maintain the Premises, including the roof, structure, HVAC,
electrical and plumbing systems, in good condition and repair.

H: ARTICLE 5. ALTERATIONS

5.1 Tenant shall not make structural alterations without Landlord's prior written consent, which shall
not be unreasonably withheld. Non-structural alterations costing less than $250,000 do not require
consent.

H: ARTICLE 6. INSURANCE

6.1 Tenant shall maintain commercial general liability insurance with limits of not less than
$5,000,000 per occurrence and all-risk property insurance on the building for its full replacement
cost, naming Landlord and its lender as additional insureds.

H: ARTICLE 7. INDEMNITY

7.1 Tenant shall indemnify Landlord against all claims arising from Tenant's use of the Premises, except
to the extent caused by Landlord's negligence or willful misconduct.

H: ARTICLE 8. CASUALTY AND CONDEMNATION

8.1 If the Premises are damaged by fire or other casualty, Tenant shall restore the Premises using
insurance proceeds unless the damage occurs during the last two (2) Lease Years, in which case either
party may terminate this Lease.

H: ARTICLE 9. SUBORDINATION; ESTOPPEL

9.1 This Lease is subordinate to any mortgage now or hereafter encumbering the Premises, provided the
mortgagee delivers a commercially reasonable non-disturbance agreement.

9.2 Estoppel Certificates. Each party shall, within ten (10) business days after request, deliver an
estoppel certificate certifying that this Lease is in full force and effect and stating any defaults.

H: ARTICLE 10. ASSIGNMENT AND SUBLETTING

10.1 Consent Required. Tenant shall not effect a Transfer without the prior written consent of Landlord,
which consent shall not be unreasonably withheld, conditioned or delayed. Any Transfer made without such
consent shall be void and shall constitute an Event of Default.

10.2 Definition of Transfer. As used in this Lease, "Transfer" means (a) any assignment, mortgage, pledge
or other encumbrance of this Lease or any interest herein, whether voluntary, involuntary or by operation
of law; (b) any sublease of all or any part of the Premises; and (c) any transfer, in one or more
transactions, of more than fifty percent (50%) of the equity interests in Tenant or any change in
control of Tenant, whether by sale of stock, merger, consolidation or otherwise.

10.3 Request for Consent. Tenant shall request consent at least thirty (30) days before the proposed
effective date of the Transfer and shall provide the name of the proposed transferee, its current
financial statements, and a description of the transaction. Landlord shall respond within twenty (20)
days after receipt of a complete request.

10.4 Conditions. Landlord may condition its consent to a Transfer described in Section 10.2(c) upon (a)
the transferee or its parent having a tangible net worth of not less than $75,000,000, and (b) at
Landlord's election, delivery of a guaranty of this Lease by the ultimate parent entity of Tenant.

10.5 Recapture. Upon a request for consent to an assignment or a sublease of more than fifty percent (50%)
of the Premises, Landlord may elect to terminate this Lease as to the affected space. Landlord's
recapture right shall not apply to a Transfer described in Section 10.2(c).

10.6 Transfer Fee. Tenant shall reimburse Landlord for its reasonable attorneys' fees incurred in
reviewing any request for consent, not to exceed $7,500 per request.

H: ARTICLE 11. DEFAULT AND REMEDIES

11.1 Events of Default. Each of the following is an "Event of Default": (a) failure to pay rent within
ten (10) days after notice; (b) failure to perform any other obligation within thirty (30) days after
notice; (c) any Transfer in violation of Article 10; or (d) Tenant's bankruptcy or insolvency.

11.2 Remedies. Upon an Event of Default, Landlord may terminate this Lease or Tenant's right of
possession, recover all rent due and future rent discounted to present value, and exercise all other
remedies available at law.

H: ARTICLE 12. SURRENDER; HOLDING OVER

12.1 Upon expiration, Tenant shall surrender the Premises in good condition, ordinary wear and tear
excepted. Holding over shall be at one hundred fifty percent (150%) of the then-current Base Rent.

H: ARTICLE 13. MISCELLANEOUS

13.1 Notices. Notices shall be in writing and delivered to Landlord at {LANDLORD_ADDR}, Attention: Asset
Manager, and to Tenant at the Premises, Attention: Chief Financial Officer, with a copy to {HALCYON_ADDR}.

13.2 Quiet Enjoyment. So long as no Event of Default exists, Tenant shall peaceably and quietly enjoy the
Premises.

13.3 Governing Law. This Lease shall be governed by the laws of the State of Ohio.

13.4 Brokers. Each party represents that it has dealt with no broker other than CBRE, Inc., whose
commission shall be paid by Landlord.

13.5 Memorandum of Lease. The parties shall execute a memorandum of this Lease for recording in the
Montgomery County Recorder's Office.

13.6 Entire Agreement. This Lease contains the entire agreement of the parties with respect to the
Premises and may be amended only in a writing signed by both parties.

13.7 Counterparts. This Lease may be executed in counterparts, each of which shall be deemed an original.

13.8 Limitation of Landlord Liability. Landlord's liability under this Lease shall be limited to its
interest in the Premises.
{signatures("IN WITNESS WHEREOF, Landlord and Tenant have executed this Lease as of the Effective Date.",
            [(LANDLORD, "Martin Q. Delacroix", "Managing Member"),
             (HALCYON, "Gregory Ashby", "Chief Financial Officer")])}
"""
    save_docx("05-real-estate/dayton-facility-lease.docx", body)


def patent_schedule() -> None:
    body = """
T: HALCYON PRECISION SYSTEMS, INC.

C: SCHEDULE OF PATENTS AND PATENT APPLICATIONS

C: (Disclosure Schedule 3.14(a) - draft as of May 1, 2027)

H: Part A - Issued United States Patents Owned by the Company

TABLE
No. | Patent No. | Title | Filing Date | Issue Date | Expiration Date | Owner of Record | Status
1 | US 7,688,214 | Air-Bearing Linear Stage with Magnetic Preload | Aug 14, 2007 | Mar 30, 2010 | Aug 14, 2027 | Halcyon Precision Systems, Inc. | Active - expires 2027
2 | US 7,801,559 | Servo Drive Current Loop Compensation | Nov 2, 2007 | Sep 21, 2010 | Nov 2, 2027 | Halcyon Precision Systems, Inc. | Active - expires 2027
3 | US 8,412,097 | Crossed-Roller Rotary Stage Assembly | Jun 3, 2010 | Apr 2, 2013 | Jun 3, 2030 | Halcyon Precision Systems, Inc. | Active
4 | US 8,956,330 | Thermal Drift Compensation for Precision Positioners | Feb 22, 2012 | Feb 17, 2015 | Feb 22, 2032 | Halcyon Precision Systems, Inc. | Active
5 | US 9,244,781 | Multi-Axis Contouring Motion Controller | Sep 9, 2013 | Jan 26, 2016 | Sep 9, 2033 | Halcyon Precision Systems, Inc. | Active
6 | US 9,871,206 | Low-Cogging Direct-Drive Motor Stator | Apr 18, 2015 | Jan 16, 2018 | Apr 18, 2035 | Halcyon Precision Systems, Inc. | Active
7 | US 10,318,452 | Vibration Isolation Mount for Linear Motors | Jul 7, 2016 | Jun 11, 2019 | Jul 7, 2036 | Halcyon Precision Systems, Inc. | Active
8 | US 10,995,013 | Absolute Encoder Interpolation Circuit | Mar 1, 2018 | May 4, 2021 | Mar 1, 2038 | Halcyon Precision Systems, Inc. | Active
9 | US 11,402,688 | Hollow-Shaft Rotary Actuator with Integrated Brake | Oct 15, 2019 | Aug 2, 2022 | Oct 15, 2039 | Halcyon Precision Systems, Inc. | Active
10 | US 11,873,540 | Adaptive Gain Scheduling for Servo Systems | Jan 20, 2021 | Jan 16, 2024 | Jan 20, 2041 | Halcyon Precision Systems, Inc. | Active
ENDTABLE

H: Part B - Pending Patent Applications

TABLE
No. | Application No. | Title | Filing Date | Owner of Record | Status
11 | US 18/664,215 | Sealed Linear Actuator for Washdown Environments | May 15, 2024 | Halcyon Precision Systems, Inc. | Pending - first office action response filed
12 | US 63/701,448 (provisional) | Torque-Sensing Direct-Drive Rotary Actuator (Project HELIX) | Apr 30, 2026 | Halcyon Precision Systems, Inc. and Caspian Robotics, Inc. (joint) | Provisional - non-provisional due Apr 30, 2027 (filed Apr 28, 2027 as US 19/118,302)
ENDTABLE

H: Part C - In-Licensed Patents

TABLE
Licensor | Patents | Agreement | Scope
Tessellate Photonics, Inc. | US 9,112,874; US 9,650,321 | Patent License Agreement dated March 15, 2022 | Non-exclusive, royalty-bearing (3% of net sales of Licensed Products)
ENDTABLE

Notes: (1) Patents No. 1 and No. 2 expire in 2027 (August 14, 2027 and November 2, 2027, respectively).
Products covered principally by these patents (the HPS-A air-bearing stage line and the SD-40 drive
family) generated approximately $14.6 million of fiscal 2026 revenue. (2) All maintenance fees due
through the date hereof have been paid. (3) Item 12 is Joint Program IP under the Joint Development
Agreement with Caspian Robotics, Inc. dated July 1, 2025, and is subject to Article 13 thereof. (4) No
Company patent is subject to any pending interference, inter partes review, or opposition proceeding.
"""
    save_docx("06-ip/patent-schedule.docx", body)


TESSELLATE = "Tessellate Photonics, Inc."
TESSELLATE_ADDR = "2200 Mission College Boulevard, Santa Clara, California 95054"


def tessellate() -> None:
    body = f"""
T: PATENT LICENSE AGREEMENT

C: {TESSELLATE} and {HALCYON}

C: Dated as of March 15, 2022

This PATENT LICENSE AGREEMENT (this "Agreement") is entered into as of March 15, 2022 (the "Effective
Date") by and between {TESSELLATE}, a California corporation ("Licensor"), and {HALCYON}, a Delaware
corporation ("Licensee").

H: RECITALS

WHEREAS, Licensor owns certain patents relating to optical encoder scale technology; and

WHEREAS, Licensee desires to obtain a non-exclusive license under such patents to manufacture and sell
precision positioning products incorporating optical encoders.

NOW, THEREFORE, the parties agree as follows:

H: ARTICLE 1. DEFINITIONS

1.1 "Licensed Patents" means United States Patent Nos. 9,112,874 and 9,650,321, and all reissues,
reexaminations, continuations and foreign counterparts thereof.

1.2 "Licensed Products" means any linear or rotary positioning stage, actuator or encoder module made,
used, sold or imported by Licensee that, absent the license granted herein, would infringe a Valid
Claim of a Licensed Patent.

1.3 "Net Sales" means the gross amounts invoiced by Licensee for Licensed Products, less (a) trade
discounts actually allowed, (b) credits for returns, (c) freight and insurance separately stated, and
(d) sales and use taxes.

1.4 "Valid Claim" means a claim of an issued and unexpired Licensed Patent that has not been held
invalid or unenforceable by a court or agency of competent jurisdiction in a decision from which no
appeal can be or has been taken.

1.5 "Territory" means worldwide.

H: ARTICLE 2. LICENSE GRANT

2.1 Grant. Subject to the terms of this Agreement, Licensor grants to Licensee a non-exclusive,
non-transferable license, without the right to sublicense, under the Licensed Patents to make, have
made, use, sell, offer for sale and import Licensed Products in the Territory.

2.2 Have-Made Rights. Licensee may have Licensed Products made by third-party contract manufacturers
solely for sale by Licensee.

2.3 Reservation. All rights not expressly granted are reserved by Licensor.

H: ARTICLE 3. ROYALTIES

3.1 Running Royalty. Licensee shall pay Licensor a royalty of three percent (3%) of Net Sales of Licensed
Products.

3.2 Minimum Annual Royalty. Licensee shall pay a minimum annual royalty of $150,000, creditable against
running royalties for the same calendar year.

3.3 Reports and Payment. Within forty-five (45) days after the end of each calendar quarter, Licensee
shall deliver a royalty report and pay all royalties due for such quarter.

H: ARTICLE 4. RECORDS AND AUDIT

4.1 Licensee shall keep complete and accurate records of Net Sales for three (3) years. Licensor may,
upon thirty (30) days' notice and not more than once per year, have an independent accountant audit
such records. If the audit reveals an underpayment exceeding five percent (5%), Licensee shall bear the
cost of the audit.

H: ARTICLE 5. PATENT MARKING AND PROSECUTION

5.1 Licensee shall mark Licensed Products in accordance with 35 U.S.C. Section 287.

5.2 Licensor shall have sole control over the prosecution and maintenance of the Licensed Patents.

H: ARTICLE 6. ENFORCEMENT

6.1 Licensor shall have the sole right, but not the obligation, to enforce the Licensed Patents against
third-party infringers.

H: ARTICLE 7. REPRESENTATIONS AND WARRANTIES

7.1 Licensor represents that it is the sole owner of the Licensed Patents and has the right to grant the
license herein. EXCEPT AS SET FORTH IN THIS SECTION 7.1, LICENSOR MAKES NO REPRESENTATION AS TO THE
VALIDITY OR SCOPE OF THE LICENSED PATENTS.

H: ARTICLE 8. INDEMNIFICATION; LIMITATION OF LIABILITY

8.1 Licensee shall indemnify Licensor against product liability claims arising from Licensed Products.

8.2 IN NO EVENT SHALL LICENSOR'S LIABILITY EXCEED THE ROYALTIES PAID HEREUNDER IN THE TWELVE (12) MONTHS
PRECEDING THE CLAIM.

H: ARTICLE 9. TERM AND TERMINATION

9.1 Term. This Agreement continues until the expiration of the last-to-expire Valid Claim of the
Licensed Patents.

9.2 Termination for Breach. Licensor may terminate this Agreement upon sixty (60) days' notice if
Licensee fails to pay royalties when due and does not cure within such period.

9.3 Termination by Licensee. Licensee may terminate this Agreement upon ninety (90) days' notice.

H: ARTICLE 10. ASSIGNMENT

10.1 No Assignment by Licensee. This Agreement and the license granted hereunder are personal to
Licensee. Licensee shall not assign, sublicense or otherwise transfer this Agreement or any rights
hereunder without the prior written consent of Licensor. Any attempted assignment or transfer in
violation of this Section 10.1 shall be void.

10.2 Assignment by Licensor. Licensor may assign this Agreement in connection with a transfer of the
Licensed Patents, provided that the assignee agrees in writing to be bound by this Agreement.
{general_provisions(11, TESSELLATE, "Licensor", TESSELLATE_ADDR, "Chief Executive Officer",
                    HALCYON, "Licensee", HALCYON_ADDR, "Chief Technology Officer",
                    law="Delaware")}
{signatures("IN WITNESS WHEREOF, the parties have executed this Patent License Agreement as of the Effective Date.",
            [(TESSELLATE, "Nikhil Sarraf", "Chief Executive Officer"),
             (HALCYON, "Priyanka Desai", "Chief Technology Officer")])}
"""
    save_docx("06-ip/inbound-patent-license-from-tessellate.docx", body)


def demand_letter() -> None:
    body = """
T: HOLLOWAY PIERCE LLP

C: 2200 Ross Avenue, Suite 4100, Dallas, Texas 75201

October 27, 2026

VIA FEDEX AND E-MAIL (gashby@halcyonprecision.example)

Gregory Ashby, Chief Financial Officer, Halcyon Precision Systems, Inc., 2750 Miamisburg-Centerville
Road, Dayton, Ohio 45459

Re: Demand for Payment - Master Services Agreement dated as of March 1, 2023 between Kestrel Logistics
Corp. and Halcyon Precision Systems, Inc.

Dear Mr. Ashby:

This firm represents Kestrel Logistics Corp. ("Kestrel") in connection with the Master Services
Agreement dated as of March 1, 2023 (the "MSA") between Kestrel and Halcyon Precision Systems, Inc.
("Halcyon"). Capitalized terms used but not defined in this letter have the meanings given in the MSA.

As of the date of this letter, Halcyon has failed to pay invoices issued by Kestrel for Services
performed between March 1, 2026 and August 31, 2026 in the aggregate principal amount of $2,412,368.40
(the "Past Due Amount"). An itemized statement of account is enclosed as Attachment 1. Kestrel demands
payment of $2,412,368.40 in overdue invoices, together with contractual interest at one percent (1%)
per month under Section 7.2 of the MSA, which as of the date of this letter totals $97,516.22.

Halcyon has asserted that portions of the Past Due Amount are subject to good faith dispute under
Section 7.3 of the MSA, citing fuel surcharge calculations and minimum pallet-position charges. Kestrel
rejects those assertions. The fuel surcharge was calculated precisely as set forth in Exhibit B to the
MSA, and the minimum pallet-position commitment of 4,200 positions is an express term of Exhibit B.
Moreover, Halcyon's dispute notices dated August 11, 2026 were delivered after the payment due date for
the majority of the invoices in question and therefore do not satisfy the timing requirement of Section
7.3. Halcyon's withholding of the Past Due Amount accordingly constitutes a breach of Section 7.2.

Kestrel likewise rejects Halcyon's contention that service credits under Section 3.1 offset the Past
Due Amount. Service credits are to be applied against future invoices in accordance with Exhibit C, are
capped at five percent (5%) of monthly Fees, and in no event exceed $180,000 for the period in
question.

Demand is hereby made that Halcyon pay the Past Due Amount, plus accrued interest, within fifteen (15)
days after the date of this letter. If payment is not received by November 11, 2026, Kestrel intends to
(a) exercise its right to terminate the MSA for non-payment under Section 8.1, (b) assert its
warehouseman's lien over Halcyon inventory held at the Columbus DC, currently valued at approximately
$11 million, and (c) commence an action in the Court of Common Pleas of Montgomery County, Ohio to
recover all amounts due, together with attorneys' fees and costs.

Kestrel is also aware of press reports that Halcyon's parent is exploring a sale of the business. Kestrel
reminds Halcyon of its obligations under Section 9.4 of the MSA and expressly reserves all of its rights
under Article 9, including its rights under Sections 9.2 and 9.3.

This letter is written without prejudice to any of Kestrel's rights and remedies, all of which are
expressly reserved. Nothing herein constitutes a waiver of any right or remedy available to Kestrel
under the MSA, at law or in equity. Please direct all communications regarding this matter to the
undersigned.

Very truly yours,

/s/ Catherine M. Doyle

Catherine M. Doyle, Partner, Holloway Pierce LLP

cc: Robert L. Haskins, Chief Commercial Officer, Kestrel Logistics Corp.; Dana Whitmore, President and
Chief Executive Officer, Halcyon Precision Systems, Inc.

Attachment 1 - Statement of Account (summary)

TABLE
Invoice Period | Invoice Nos. | Invoiced | Paid | Outstanding
March 2026 | KL-26-0301 to KL-26-0318 | $541,220.14 | $212,900.00 | $328,320.14
April 2026 | KL-26-0401 to KL-26-0417 | $528,775.60 | $140,000.00 | $388,775.60
May 2026 | KL-26-0501 to KL-26-0521 | $553,102.33 | $120,000.00 | $433,102.33
June 2026 | KL-26-0601 to KL-26-0615 | $519,640.87 | $110,000.00 | $409,640.87
July 2026 | KL-26-0701 to KL-26-0719 | $537,315.02 | $120,000.00 | $417,315.02
August 2026 | KL-26-0801 to KL-26-0820 | $545,214.44 | $110,000.00 | $435,214.44
Total | | $3,225,268.40 | $812,900.00 | $2,412,368.40
ENDTABLE
"""
    save_docx("07-litigation/kestrel-dispute-demand-letter.docx", body)


def hsr_memo() -> None:
    body = """
T: MEMORANDUM

C: PRIVILEGED AND CONFIDENTIAL - ATTORNEY-CLIENT COMMUNICATION - ATTORNEY WORK PRODUCT

TO: J. Smith, Partner

FROM: A. Rao, Senior Associate

CC: K. Patel, Paralegal; Matter File No. 24-1182 (Meridian Acquisition)

DATE: May 3, 2027

RE: Hart-Scott-Rodino Act Analysis - Proposed Acquisition of Halcyon Precision Systems, Inc. by Meridian
Industrial Holdings, Inc.

H: 1. Question Presented

Whether the proposed acquisition by Meridian Industrial Holdings, Inc. ("Meridian") of 100% of the
outstanding voting securities of Halcyon Precision Systems, Inc. ("Halcyon") from Halcyon Holdings LLC
(the "Seller") for a base purchase price of $412,000,000 (the "Transaction") requires a premerger
notification filing under the Hart-Scott-Rodino Antitrust Improvements Act of 1976, as amended (the "HSR
Act"), and, if so, the impact on the signing and closing timeline.

H: 2. Short Answer

Yes. An HSR filing is required because the value of the voting securities to be held as a result of the
Transaction exceeds the 2027 size-of-transaction threshold of $137.6 million (as adjusted by the Federal
Trade Commission effective February 2027), and both parties satisfy the size-of-person test. The
Transaction may not close until the expiration or early termination of the statutory 30-day waiting
period. As of the date of this memorandum, no filing has been made by either party.

H: 3. Analysis

3.1 Size-of-Transaction Test. The acquiring person will hold 100% of Halcyon's voting securities, valued
at the acquisition price of $412,000,000. This exceeds the adjusted $137.6 million threshold. Because the
value is below the adjusted threshold above which the size-of-person test is inapplicable (approximately
$551 million), we must also consider the size-of-person test.

3.2 Size-of-Person Test. Meridian's ultimate parent entity is Meridian Industrial Holdings, Inc. itself,
which had total assets of approximately $2.3 billion and annual net sales of approximately $1.8 billion
as of its most recent regularly prepared balance sheet. Halcyon's ultimate parent entity is Summit Ridge
Capital Partners IV, L.P., which controls the Seller. Halcyon itself had annual net sales of
approximately $196 million for fiscal 2026. Both parties exceed the applicable size-of-person thresholds.

3.3 Exemptions. We have considered the exemptions under 16 C.F.R. Parts 801 and 802 and conclude that
none applies. In particular, the acquisition is not an acquisition of goods or realty in the ordinary
course, does not involve foreign persons or foreign assets, and is not an intraperson transaction.

3.4 Filing Fee. Based on the FTC's 2027 fee schedule, the filing fee for a transaction valued at $412
million falls in the tier applicable to transactions of at least $195.3 million (as adjusted) but less
than $604.7 million (as adjusted). Under the draft Stock Purchase Agreement, Buyer bears the filing fee.

3.5 Content of Filing. Under the amended HSR form rules, the filing will require, among other things, a
transaction description, overlap narratives, supply relationship descriptions, organizational charts,
and certain transaction-related documents (Item 4(c) and 4(d) documents). The client should be reminded
that board presentations and deal-team analyses prepared by or for officers or directors may need to be
produced.

3.6 Competitive Overlap. Meridian's Motion Solutions segment manufactures linear actuators and servo
drives, which overlap with certain Halcyon product lines. Based on our preliminary review of market
share data provided by the client, we do not expect a Second Request, but the overlap narratives should
be prepared carefully. Halcyon's customer Northwind Automation Corp. and supplier relationships with
Kestrel Logistics Corp. should be described accurately in the supply relationship section.

H: 4. Timeline and Recommendations

4.1 Waiting Period. The initial waiting period is thirty (30) days from the date both parties have filed
(or, if the 30th day falls on a weekend or holiday, the next business day). Early termination may be
requested but is discretionary.

4.2 Proposed Schedule. Signing is targeted for May 12, 2027. The draft Stock Purchase Agreement
(Section 6.4) requires each party to file within ten (10) business days after signing, i.e., by May 26,
2027. If both parties file on May 26, 2027, the waiting period would expire at 11:59 p.m. Eastern Time on
June 25, 2027, and the earliest possible closing date would be June 28, 2027 (absent early termination).

4.3 Recommendations. (a) Begin collecting Item 4(c) and 4(d) documents from both Meridian and Halcyon
immediately. (b) Consider filing on the basis of an executed letter of intent or agreement in principle
before signing to accelerate the timeline. (c) Ensure that the SPA outside date (currently proposed as
September 30, 2027) provides sufficient cushion for a potential Second Request. (d) Coordinate with
Seller's counsel (James Whitfield, Barrow & Lane LLP) on Halcyon's filing, which must be made by Summit
Ridge Capital Partners IV, L.P. as ultimate parent entity.

H: 5. Other Regulatory Matters

5.1 CFIUS. Meridian is a U.S. person with no foreign ownership that would render it a "foreign person."
Accordingly, a CFIUS filing is not required. See the export control classification summary in the data
room for additional detail.

5.2 State Filings. No state premerger notification is required.
"""
    save_docx("08-regulatory/hsr-analysis-memo.docx", body)


def export_control() -> None:
    body = """
T: HALCYON PRECISION SYSTEMS, INC.

C: EXPORT CONTROL CLASSIFICATION SUMMARY

C: Prepared by Halcyon Trade Compliance - Updated April 22, 2027

H: 1. Purpose and Scope

This summary sets forth the export control classifications of the Company's principal product lines
under the Export Administration Regulations, 15 C.F.R. Parts 730-774 (the "EAR"), and the Company's
analysis of the applicability of the International Traffic in Arms Regulations (the "ITAR") and review
by the Committee on Foreign Investment in the United States ("CFIUS"), prepared at the request of
Meridian Industrial Holdings, Inc. in connection with Project Meridian.

H: 2. Product Classifications

TABLE
Product Line | Description | ECCN | Basis | FY2026 Export Revenue
HPS-A Series | Air-bearing linear stages | EAR99 | Self-classification; not described on the CCL | $4.1 million
HPS-L Series | Linear motor stages (standard accuracy) | EAR99 | Self-classification | $6.8 million
HPS-R Series | Crossed-roller rotary stages | EAR99 | Self-classification | $3.2 million
SD-40 / SD-60 | Servo drives | EAR99 | Self-classification | $5.5 million
HX-200 | Hollow-shaft rotary actuators | EAR99 | Self-classification | $2.9 million
HPS-9000 Series | Ultra-precision multi-axis contouring stages supplied with MC-9000 controller as integrated machine-tool axes | 2B001 | BIS CCATS G123456 (2023) | $1.7 million
MC-9000 (when sold with HPS-9000) | 5-axis contouring motion controller | 2B001 | Classified as part of the 2B001 system | Included above
ENDTABLE

H: 3. Licensing Status

3.1 EAR99 Items. EAR99 items may generally be exported without a license except to embargoed
destinations, prohibited end users or prohibited end uses. The Company screens all orders against the
Consolidated Screening List.

3.2 ECCN 2B001 Items. Items classified under ECCN 2B001 are controlled for national security (NS2),
nuclear nonproliferation (NP1) and anti-terrorism (AT1) reasons and require a license for export to
destinations including China, Russia and other Country Group D countries. The Company holds BIS export
license D1187742 (valid through March 31, 2028) authorizing exports of HPS-9000 systems to specified end
users in Taiwan and South Korea. No 2B001 items have been exported to China since 2021.

3.3 Voluntary Disclosures. The Company has not filed any voluntary self-disclosure with BIS or OFAC in
the past five (5) years and is not aware of any violation of export control or sanctions laws.

H: 4. ITAR

The Company does not design, manufacture or export any defense articles or furnish defense services as
defined in 22 C.F.R. Part 120. None of the Company's products is described on the United States
Munitions List. The Company is not registered with the Directorate of Defense Trade Controls and is not
required to be registered. ITAR is not applicable to the Company's business.

H: 5. CFIUS

Although the HPS-9000 and MC-9000 products are "critical technologies" within the meaning of 31 C.F.R.
Section 800.215 by reason of their classification under ECCN 2B001, CFIUS jurisdiction extends only to
transactions by or with foreign persons. Meridian Industrial Holdings, Inc. is a Delaware corporation
whose shares are listed on the New York Stock Exchange and which is not controlled by any foreign person.
Accordingly, the Transaction is not a "covered transaction" and CFIUS is not triggered; no mandatory
declaration or voluntary notice is required. Should Meridian's ownership change, or should any foreign
co-investor participate in the acquisition, this conclusion should be revisited.

H: 6. Post-Closing Considerations

6.1 The BIS license D1187742 is issued to the Company and will remain valid following a stock purchase,
as the licensee entity does not change. BIS should be notified of the change in ownership in accordance
with 15 C.F.R. Section 750.10 if the Company's name or address changes.

6.2 Meridian should integrate the Company's export compliance program into its own program within
ninety (90) days after Closing.

Prepared by: Nadia Farouk, Trade Compliance Manager

Reviewed by: Priyanka Desai, Chief Technology Officer
"""
    save_docx("08-regulatory/export-control-classification.docx", body)


def build() -> None:
    ceo_employment()
    retention_plan()
    lease()
    patent_schedule()
    tessellate()
    demand_letter()
    hsr_memo()
    export_control()
