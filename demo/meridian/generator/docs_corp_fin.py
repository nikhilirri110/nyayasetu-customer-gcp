"""01-corporate and 03-finance documents (fictional)."""

from lib import HALCYON, HALCYON_ADDR, general_provisions, save_docx, signatures


def certificate() -> None:
    body = f"""
T: AMENDED AND RESTATED CERTIFICATE OF INCORPORATION

C: OF

C: HALCYON PRECISION SYSTEMS, INC.

C: (Filed with the Secretary of State of the State of Delaware on March 3, 2016)

Halcyon Precision Systems, Inc., a corporation organized and existing under the General Corporation
Law of the State of Delaware (the "Corporation"), hereby certifies as follows:

A. The name of the Corporation is Halcyon Precision Systems, Inc. The Corporation's original Certificate
of Incorporation was filed with the Secretary of State of the State of Delaware on August 22, 2008
under the name "Halcyon Motion, Inc."

B. This Amended and Restated Certificate of Incorporation, which restates and integrates and further
amends the Certificate of Incorporation of the Corporation, was duly adopted in accordance with
Sections 242 and 245 of the General Corporation Law of the State of Delaware (the "DGCL") and by the
written consent of the sole stockholder of the Corporation in accordance with Section 228 of the DGCL.

C. The text of the Certificate of Incorporation of the Corporation is hereby amended and restated in its
entirety to read as follows:

H: ARTICLE I. NAME

The name of the Corporation is Halcyon Precision Systems, Inc.

H: ARTICLE II. REGISTERED OFFICE AND AGENT

The address of the Corporation's registered office in the State of Delaware is 251 Little Falls Drive,
City of Wilmington, County of New Castle, Delaware 19808. The name of its registered agent at such
address is Corporation Service Company.

H: ARTICLE III. PURPOSE

The purpose of the Corporation is to engage in any lawful act or activity for which corporations may be
organized under the DGCL.

H: ARTICLE IV. CAPITAL STOCK

4.1 Authorized Shares. The total number of shares of all classes of capital stock that the Corporation
is authorized to issue is Ten Million (10,000,000) shares of Common Stock, par value $0.001 per share
("Common Stock").

4.2 Voting. Each holder of Common Stock shall be entitled to one vote for each share of Common Stock held
of record on all matters on which stockholders generally are entitled to vote.

4.3 Dividends. Subject to applicable law, holders of Common Stock shall be entitled to receive dividends
when, as and if declared by the Board of Directors out of funds legally available therefor.

4.4 No Preemptive Rights. No stockholder shall have any preemptive right to subscribe for or purchase any
shares of capital stock of the Corporation, except as may be expressly provided by written agreement.

H: ARTICLE V. BOARD OF DIRECTORS

5.1 Number. The number of directors of the Corporation shall be fixed from time to time by resolution of
the Board of Directors or by the stockholders.

5.2 Election. Directors need not be elected by written ballot unless the Bylaws so provide.

5.3 Bylaws. In furtherance and not in limitation of the powers conferred by law, the Board of Directors
is expressly authorized to adopt, amend or repeal the Bylaws of the Corporation, subject to the power of
the stockholders to adopt, amend or repeal any Bylaw.

H: ARTICLE VI. LIMITATION OF DIRECTOR AND OFFICER LIABILITY

To the fullest extent permitted by the DGCL as it now exists or may hereafter be amended, no director or
officer of the Corporation shall be personally liable to the Corporation or its stockholders for
monetary damages for breach of fiduciary duty as a director or officer. Any repeal or modification of
this Article VI shall not adversely affect any right or protection of a director or officer existing at
the time of such repeal or modification.

H: ARTICLE VII. INDEMNIFICATION

7.1 Right to Indemnification. The Corporation shall indemnify and advance expenses to, to the fullest
extent permitted by applicable law, any person who was or is made a party or is threatened to be made a
party to any action, suit or proceeding by reason of the fact that he or she is or was a director or
officer of the Corporation, or, while a director or officer, is or was serving at the request of the
Corporation as a director, officer, employee or agent of another entity.

7.2 Non-Exclusivity. The rights conferred by this Article VII shall not be exclusive of any other right
that any person may have or hereafter acquire under any statute, the Bylaws, any agreement, any vote of
stockholders or disinterested directors or otherwise.

H: ARTICLE VIII. EXCLUSIVE FORUM

Unless the Corporation consents in writing to the selection of an alternative forum, the Court of
Chancery of the State of Delaware shall be the sole and exclusive forum for (a) any derivative action
brought on behalf of the Corporation, (b) any action asserting a claim of breach of fiduciary duty owed
by any director, officer or stockholder of the Corporation, (c) any action arising pursuant to any
provision of the DGCL, this Certificate of Incorporation or the Bylaws, or (d) any action asserting a
claim governed by the internal affairs doctrine.

H: ARTICLE IX. SECTION 203

The Corporation expressly elects not to be governed by Section 203 of the DGCL.

H: ARTICLE X. AMENDMENT

The Corporation reserves the right to amend, alter, change or repeal any provision contained in this
Certificate of Incorporation in the manner now or hereafter prescribed by statute, and all rights
conferred upon stockholders herein are granted subject to this reservation.

IN WITNESS WHEREOF, the Corporation has caused this Amended and Restated Certificate of Incorporation to
be signed by its duly authorized officer on March 3, 2016.

H: HALCYON PRECISION SYSTEMS, INC.

By: /s/ Dana Whitmore

Name: Dana Whitmore

Title: President and Chief Executive Officer
"""
    save_docx("01-corporate/certificate-of-incorporation.docx", body)


def bylaws() -> None:
    body = """
T: AMENDED AND RESTATED BYLAWS OF HALCYON PRECISION SYSTEMS, INC.

C: (Excerpt - Articles II, III, V, VII and IX)

C: Adopted March 3, 2016; last amended February 19, 2026

H: ARTICLE II. MEETINGS OF STOCKHOLDERS

2.1 Place of Meetings. Meetings of stockholders may be held at such place, within or without the State
of Delaware, or by means of remote communication, as the Board of Directors may determine.

2.2 Annual Meeting. The annual meeting of stockholders shall be held on such date and at such time as
the Board of Directors shall designate, for the election of directors and the transaction of such other
business as may properly come before the meeting.

2.3 Special Meetings. Special meetings of stockholders may be called by the Board of Directors, the
Chairperson of the Board, the Chief Executive Officer or the holders of a majority of the outstanding
shares entitled to vote.

2.4 Action by Written Consent. Any action required or permitted to be taken at any meeting of
stockholders may be taken without a meeting, without prior notice and without a vote, if a consent in
writing setting forth the action so taken is signed by the holders of outstanding stock having not less
than the minimum number of votes necessary to authorize such action at a meeting at which all shares
entitled to vote thereon were present and voted.

H: ARTICLE III. DIRECTORS

3.1 Powers. The business and affairs of the Corporation shall be managed by or under the direction of
the Board of Directors.

3.2 Number; Term. The Board of Directors shall consist of five (5) directors, or such other number as may
be fixed by resolution of the Board or the stockholders. Each director shall hold office until a
successor is elected and qualified or until the director's earlier death, resignation or removal.

3.3 Removal; Vacancies. Any director may be removed, with or without cause, by the holders of a majority
of the shares then entitled to vote at an election of directors. Vacancies may be filled by the
stockholders or by a majority of the directors then in office.

3.4 Quorum. A majority of the total number of directors shall constitute a quorum for the transaction of
business.

3.5 Action Without Meeting. Any action required or permitted to be taken at any meeting of the Board may
be taken without a meeting if all members of the Board consent thereto in writing or by electronic
transmission.

3.6 Committees. The Board may designate one or more committees, each consisting of one or more
directors, including an Audit Committee and a Compensation Committee.

3.7 Meetings by Remote Communication. Members of the Board may participate in meetings by conference
telephone or video conference by means of which all persons participating can hear each other.

H: ARTICLE V. OFFICERS

5.1 Officers. The officers of the Corporation shall include a President and Chief Executive Officer, a
Chief Financial Officer, a Secretary and such other officers as the Board may from time to time appoint.

5.2 Chief Executive Officer. The Chief Executive Officer shall have general supervision of the business
of the Corporation and shall have the power to execute contracts and other instruments on behalf of the
Corporation.

5.3 Signing Authority. Any contract involving aggregate payments by or to the Corporation in excess of
$5,000,000, any agreement for the sale of the Corporation or any of its material assets, and any
incurrence of indebtedness in excess of $10,000,000 shall require the prior approval of the Board.

H: ARTICLE VII. STOCK

7.1 Certificates; Uncertificated Shares. Shares of the Corporation's stock may be certificated or
uncertificated, as provided under Delaware law. As of the date hereof, all outstanding shares are
represented by Certificate No. C-1.

7.2 Transfers. Transfers of stock shall be made only upon the transfer books of the Corporation, kept at
an office of the Corporation or by transfer agents designated to transfer shares of stock of the
Corporation. No restriction on the transfer of shares shall be binding on the Corporation unless noted
conspicuously on the certificate or contained in a written agreement to which the Corporation is a
party.

7.3 Record Date. The Board may fix a record date for determining stockholders entitled to notice of or to
vote at any meeting, or to receive any dividend or distribution.

H: ARTICLE IX. INDEMNIFICATION

9.1 Indemnification. The Corporation shall indemnify its directors and officers to the fullest extent
permitted by the DGCL, and shall advance expenses incurred in defending any proceeding in advance of its
final disposition upon receipt of an undertaking to repay such amounts if it is ultimately determined
that the indemnitee is not entitled to indemnification.

9.2 Insurance. The Corporation may purchase and maintain insurance on behalf of any person who is or was
a director, officer, employee or agent of the Corporation against any liability asserted against such
person in any such capacity.

9.3 Survival. The rights conferred by this Article IX shall continue as to a person who has ceased to be
a director or officer and shall inure to the benefit of such person's heirs, executors and
administrators, and shall not be adversely affected by any amendment of these Bylaws with respect to
acts or omissions occurring prior to such amendment.

CERTIFIED as a true and correct excerpt of the Amended and Restated Bylaws of Halcyon Precision Systems,
Inc. as in effect on the date hereof.

Date: April 30, 2027

/s/ Gregory Ashby, Secretary
"""
    save_docx("01-corporate/bylaws-excerpt.docx", body)


def cap_table() -> None:
    body = """
T: HALCYON PRECISION SYSTEMS, INC.

C: CAPITALIZATION TABLE

C: As of April 30, 2027 (prepared by the Company for Project Meridian)

H: Part A - Issued and Outstanding Capital Stock of Halcyon Precision Systems, Inc.

TABLE
Holder | Class | Shares Held | Certificate No. | % Outstanding | % Fully Diluted
Halcyon Holdings LLC | Common Stock, $0.001 par value | 8,000,000 | C-1 | 100.00% | 100.00%
Total authorized Common Stock | - | 10,000,000 | - | - | -
Total issued and outstanding | - | 8,000,000 | - | 100.00% | 100.00%
Treasury shares | - | 0 | - | - | -
ENDTABLE

H: Part B - Options, Warrants and Other Rights

TABLE
Instrument | Plan / Agreement | Outstanding | Notes
Stock options | 2016 Equity Incentive Plan | 0 | Plan terminated December 15, 2022; all outstanding options cashed out and cancelled
Warrants | n/a | 0 | None issued
Convertible notes | n/a | 0 | None issued
Phantom equity / SARs | n/a | 0 | None; see Key Employee Retention Plan (cash awards)
Profits interests in Seller | Halcyon Holdings LLC Agreement | 1,150,000 Class B Units | Held by management at the Seller level; not an obligation of the Company
ENDTABLE

H: Part C - Ownership of Halcyon Holdings LLC (Seller), for information only

TABLE
Member | Class | Units | % of Total Units
Summit Ridge Capital Partners IV, L.P. | Class A | 7,020,000 | 78.00%
Summit Ridge Co-Invest IV, L.P. | Class A | 630,000 | 7.00%
Management Holders (11 individuals) | Class A | 200,000 | 2.22%
Management Holders (profits interests) | Class B | 1,150,000 | 12.78%
Total | - | 9,000,000 | 100.00%
ENDTABLE

Notes: (1) The Company has no subsidiaries other than Halcyon Precision Systems Mexico, S. de R.L. de C.V.
(99% owned by the Company and 1% by Halcyon Holdings LLC), which is dormant. (2) No stockholder
agreement, voting agreement, right of first refusal or co-sale agreement applies to the shares of the
Company. (3) All 8,000,000 shares of Common Stock are pledged to First State National Bank as collateral
under the Credit Agreement dated as of October 15, 2024 and will be released upon payoff at Closing.
(4) Under the proposed Stock Purchase Agreement, Meridian Industrial Holdings, Inc. will acquire all
8,000,000 shares from Halcyon Holdings LLC for a base purchase price of $412,000,000, subject to
customary adjustments.
"""
    save_docx("01-corporate/capitalization-table.docx", body)


def board_minutes() -> None:
    body = """
T: HALCYON PRECISION SYSTEMS, INC.

C: MINUTES OF MEETINGS OF THE BOARD OF DIRECTORS - CALENDAR YEAR 2026

C: (Compiled for the data room; privileged portions redacted)

H: MEETING OF FEBRUARY 19, 2026

Directors present: Charles Wen (Chair), Dana Whitmore, Hannah Liu, Victor Almeida, Susan Pratt.
Also present: Gregory Ashby (CFO and Secretary), Marcus Ellery (COO). A quorum was present. Ms. Pratt
participated by video conference.

1. Fiscal 2025 Results. Mr. Ashby reviewed preliminary unaudited results for fiscal 2025: revenue of
$187.4 million (up 9.1% year over year) and adjusted EBITDA of $41.2 million. He noted that Northwind
Automation Corp. represented approximately 21% of 2025 revenue.

2. Bylaw Amendment. Upon motion duly made and seconded, the Board unanimously adopted an amendment to
Section 5.3 of the Bylaws raising the Board approval threshold for contracts to $5,000,000.

3. Vantage ERP. Mr. Ellery reported that the Vantage ERP implementation reached go-live on January 12,
2026 for financials and manufacturing modules.

H: MEETING OF MAY 21, 2026

Directors present: all directors. Also present: Mr. Ashby, Mr. Ellery and, for item 2, representatives
of Lockwood Hale & Co. ("Lockwood Hale").

1. First Quarter Results. Mr. Ashby reported first quarter revenue of $49.8 million.

2. Strategic Alternatives. Mr. Wen reported that Halcyon Holdings LLC, as sole stockholder, had
requested that the Board evaluate strategic alternatives, including a sale of the Company. Following
discussion, the Board authorized management to engage Lockwood Hale as financial advisor and to prepare
a confidential information memorandum. Ms. Whitmore noted her interest in the process by virtue of her
employment agreement and abstained from the vote.

3. Caspian JDA. Ms. Whitmore reported that Project HELIX under the Joint Development Agreement with
Caspian Robotics, Inc. had met its Phase 2 milestone, and that two joint provisional patent
applications had been filed.

H: MEETING OF AUGUST 20, 2026

Directors present: all directors. Also present: Mr. Ashby and Mr. Ellery.

1. Kestrel Service Issues. Mr. Ellery reported continuing Service Level failures by Kestrel Logistics
Corp. at the Columbus distribution center, including mis-shipments to Northwind. Management had
delivered invoice dispute notices to Kestrel under Section 7.3 of the Master Services Agreement covering
fuel surcharge overbilling and minimum pallet-position charges and was withholding the disputed
amounts.

2. Sale Process. Lockwood Hale reported that fourteen parties had executed confidentiality agreements
and that first-round indications of interest were due September 30, 2026.

H: MEETING OF NOVEMBER 12, 2026

Directors present: all directors. Also present: Mr. Ashby, Mr. Ellery and Rebecca Tallis of Barrow &
Lane LLP, outside counsel to the Company and the Seller.

1. Kestrel Dispute. Ms. Tallis reviewed the demand letter dated October 27, 2026 from counsel to Kestrel
Logistics Corp. asserting that $2.4 million of invoices under the Master Services Agreement are overdue
and threatening litigation. Management's position is that the invoices are subject to good faith
disputes under Section 7.3 and that Kestrel owes substantial service credits. The Board directed
management to respond through counsel, to continue settlement discussions, and to treat the matter as a
pending dispute for purposes of disclosure in the sale process. Ms. Tallis noted that no complaint has
been filed as of the date of the meeting.

2. Sale Process. Lockwood Hale reported that second-round bids had been received from three parties and
that Meridian Industrial Holdings, Inc. had submitted the highest bid, at an enterprise value of $412
million. The Board authorized management to negotiate exclusively with Meridian for a period of sixty
(60) days, subject to extension.

3. Key Employee Retention Plan. Upon recommendation of the Compensation Committee, the Board adopted the
Halcyon Precision Systems, Inc. Key Employee Retention Plan, effective December 1, 2026, with an
aggregate retention pool of $3.1 million payable upon the closing of a Sale Transaction.

4. Credit Facility. Mr. Ashby reported that $61.5 million was outstanding under the revolving credit
facility with First State National Bank and that the facility would be repaid at the closing of any
sale.

There being no further business, the meeting was adjourned.

/s/ Gregory Ashby, Secretary
"""
    save_docx("01-corporate/board-minutes-2026.docx", body)


FSNB = "First State National Bank"
FSNB_ADDR = "400 East Broad Street, Columbus, Ohio 43215"


def credit_agreement() -> None:
    body = f"""
T: CREDIT AGREEMENT

C: dated as of October 15, 2024

C: among

C: {HALCYON}, as Borrower,

C: HALCYON HOLDINGS LLC, as Holdings,

C: and

C: {FSNB.upper()}, as Lender

C: $85,000,000 Senior Secured Revolving Credit Facility

This CREDIT AGREEMENT (this "Agreement") is entered into as of October 15, 2024 among {HALCYON}, a
Delaware corporation (the "Borrower"), Halcyon Holdings LLC, a Delaware limited liability company
("Holdings"), and {FSNB}, a national banking association (the "Lender").

H: ARTICLE 1. DEFINITIONS

1.1 Defined Terms. As used in this Agreement, the following terms have the meanings specified below:

"Applicable Margin" means 2.25% per annum for SOFR Loans and 1.25% per annum for Base Rate Loans,
subject to adjustment as set forth in the pricing grid in Schedule 1.1.

"Change of Control" means (a) Holdings shall cease to own, directly, beneficially and of record, one
hundred percent (100%) of the issued and outstanding Equity Interests of the Borrower; (b) Summit Ridge
Capital Partners IV, L.P. and its Affiliates (the "Sponsor") shall cease to own, directly or
indirectly, more than fifty percent (50%) of the voting Equity Interests of Holdings or shall cease to
have the right to appoint a majority of the board of managers of Holdings; or (c) any "change of
control" or similar event shall occur under any document governing Material Indebtedness.

"Collateral" means all property of the Loan Parties that is subject to a Lien in favor of the Lender
under the Security Documents, including all Equity Interests of the Borrower.

"Commitment" means the Lender's obligation to make Revolving Loans and issue Letters of Credit in an
aggregate principal amount not to exceed $85,000,000.

"Default" means any event or condition that, with the giving of notice, the lapse of time or both, would
constitute an Event of Default.

"Equity Interests" means shares of capital stock, partnership interests, membership interests or other
ownership interests in any Person, and any warrants, options or rights to acquire the same.

"Indebtedness" of any Person means, without duplication, (a) all obligations for borrowed money; (b) all
obligations evidenced by bonds, notes or similar instruments; (c) all obligations for the deferred
purchase price of property or services (other than trade payables incurred in the ordinary course); (d)
all capital lease obligations; and (e) all guarantees of any of the foregoing.

"Lien" means any mortgage, pledge, hypothecation, security interest, encumbrance, charge or other lien of
any kind, including any conditional sale or other title retention agreement.

"Loan Documents" means this Agreement, the Note, the Security Documents and each other document executed
in connection herewith.

"Loan Parties" means the Borrower and Holdings.

"Material Indebtedness" means Indebtedness of any Loan Party in an aggregate principal amount exceeding
$5,000,000.

"Maturity Date" means October 15, 2029.

"Obligations" means all loans, advances, debts, liabilities and obligations of the Loan Parties under the
Loan Documents.

"Permitted Liens" has the meaning set forth in Section 7.2.

"Security Documents" means the Pledge and Security Agreement dated as of the date hereof and each other
agreement granting a Lien to the Lender.

"SOFR" means the secured overnight financing rate published by the Federal Reserve Bank of New York.

H: ARTICLE 2. THE CREDIT FACILITY

2.1 Revolving Loans. Subject to the terms and conditions hereof, the Lender agrees to make revolving loans
(the "Revolving Loans") to the Borrower from time to time before the Maturity Date in an aggregate
principal amount at any time outstanding not to exceed the Commitment.

2.2 Borrowing Procedure. The Borrower shall give the Lender irrevocable notice of each borrowing not later
than 11:00 a.m. (New York City time) three (3) Business Days prior to a SOFR borrowing and one (1)
Business Day prior to a Base Rate borrowing.

2.3 Letters of Credit. The Lender shall issue standby letters of credit for the account of the Borrower in
an aggregate face amount not to exceed $10,000,000, which shall reduce availability under the Commitment
on a dollar-for-dollar basis.

2.4 Interest. Revolving Loans shall bear interest at SOFR or the Base Rate, as elected by the Borrower,
plus the Applicable Margin. Upon the occurrence and during the continuance of an Event of Default,
Obligations shall bear interest at an additional two percent (2%) per annum.

2.5 Commitment Fee. The Borrower shall pay a commitment fee of 0.30% per annum on the unused portion of
the Commitment, payable quarterly in arrears.

2.6 Voluntary Prepayment. The Borrower may prepay Revolving Loans in whole or in part at any time without
premium or penalty, subject to reimbursement of breakage costs for SOFR Loans.

2.7 Termination of Commitment. The Borrower may terminate the Commitment in full upon not less than three
(3) Business Days' prior written notice to the Lender, provided that all Obligations are paid in full
(and all Letters of Credit are cash collateralized at 103% of their face amount) concurrently with such
termination. Upon such payment the Lender shall deliver releases of all Liens on the Collateral.

H: ARTICLE 3. CONDITIONS PRECEDENT

3.1 Closing Conditions. The obligation of the Lender to make the initial Revolving Loan is subject to
receipt of executed Loan Documents, perfection of Liens on the Collateral (including delivery of stock
certificate No. C-1 of the Borrower with an undated stock power), legal opinions, and payment of fees.

3.2 Each Borrowing. The obligation of the Lender to make any Revolving Loan is subject to the accuracy of
the representations and warranties and the absence of any Default or Event of Default.

H: ARTICLE 4. REPRESENTATIONS AND WARRANTIES

4.1 Each Loan Party represents that it is duly organized, has the power to execute and perform the Loan
Documents, that the Loan Documents constitute its legal, valid and binding obligations, and that the
financial statements delivered to the Lender fairly present its financial condition.

H: ARTICLE 5. AFFIRMATIVE COVENANTS

5.1 Financial Statements. The Borrower shall deliver audited annual financial statements within one
hundred twenty (120) days after each fiscal year end and unaudited quarterly financial statements within
forty-five (45) days after each fiscal quarter end.

5.2 Notice of Material Events. The Borrower shall promptly notify the Lender of any Default, any
litigation or claim involving more than $1,000,000, and any proposed Change of Control.

5.3 Insurance; Maintenance. The Borrower shall maintain insurance and its properties in accordance with
prudent industry practice.

H: ARTICLE 6. FINANCIAL COVENANTS

6.1 Total Leverage Ratio. The Borrower shall not permit the ratio of Total Funded Debt to Consolidated
EBITDA for any period of four consecutive fiscal quarters to exceed 3.25 to 1.00.

6.2 Fixed Charge Coverage Ratio. The Borrower shall not permit the Fixed Charge Coverage Ratio for any
period of four consecutive fiscal quarters to be less than 1.25 to 1.00.

H: ARTICLE 7. NEGATIVE COVENANTS

7.1 Indebtedness. No Loan Party shall create, incur or suffer to exist any Indebtedness other than (a) the
Obligations; (b) capital lease obligations not exceeding $7,500,000 in the aggregate; and (c) unsecured
Indebtedness not exceeding $5,000,000 in the aggregate.

7.2 Liens. No Loan Party shall create, incur, assume or suffer to exist any Lien upon any of its property,
whether now owned or hereafter acquired, other than the following ("Permitted Liens"): (a) Liens in
favor of the Lender; (b) Liens for taxes not yet due; (c) statutory Liens of landlords, carriers and
warehousemen arising in the ordinary course; (d) purchase money Liens securing Indebtedness permitted
under Section 7.1(b); and (e) other Liens securing obligations not exceeding $1,000,000 in the aggregate.

7.3 Fundamental Changes. No Loan Party shall merge, consolidate, liquidate or dissolve, or sell all or
substantially all of its assets, except that any Subsidiary may merge into the Borrower.

7.4 Restricted Payments. The Borrower shall not declare or pay any dividend or distribution to Holdings
except (a) tax distributions and (b) other distributions not exceeding $10,000,000 in any fiscal year so
long as no Default exists.

7.5 Transactions with Affiliates. No Loan Party shall enter into any transaction with an Affiliate except
on terms no less favorable than would be obtained in an arm's-length transaction.

H: ARTICLE 8. EVENTS OF DEFAULT

8.1 Events of Default. Each of the following shall constitute an "Event of Default":

(a) the Borrower fails to pay any principal when due, or fails to pay any interest or fee within three (3)
Business Days after the date due;

(b) any representation or warranty made by any Loan Party proves to have been incorrect in any material
respect when made;

(c) any Loan Party fails to observe any covenant contained in Article 6 or Article 7;

(d) any Loan Party fails to observe any other covenant and such failure continues for thirty (30) days
after notice from the Lender;

(e) any Loan Party defaults in the payment of any Material Indebtedness or any event occurs that permits
the acceleration of Material Indebtedness;

(f) any Loan Party commences a voluntary case under any bankruptcy law or makes a general assignment for
the benefit of creditors;

(g) an involuntary bankruptcy proceeding is commenced against any Loan Party and is not dismissed within
sixty (60) days;

(h) one or more judgments for the payment of money in an aggregate amount exceeding $2,500,000 are
rendered against any Loan Party and remain unsatisfied and unstayed for forty-five (45) days;

(i) any ERISA Event occurs that could reasonably be expected to result in liability exceeding $2,500,000;

(j) any Loan Document ceases to be in full force and effect or any Lien ceases to be a valid and perfected
first-priority Lien on any material portion of the Collateral;

(k) a Change of Control shall occur; or

(l) any Loan Party contests the validity or enforceability of any Loan Document.

8.2 Remedies. Upon the occurrence of any Event of Default, the Lender may, by notice to the Borrower, (a)
terminate the Commitment; (b) declare all Obligations immediately due and payable; (c) require cash
collateralization of all Letters of Credit; and (d) exercise all rights and remedies under the Loan
Documents and applicable law, including foreclosure on the Equity Interests of the Borrower pledged as
Collateral. Upon an Event of Default under Section 8.1(f) or (g), all Obligations shall automatically
become due and payable.

8.3 Consent to Change of Control. The Lender may, in its sole discretion, consent in writing to a
transaction that would otherwise constitute a Change of Control, and any such consent may be conditioned
upon amendments to this Agreement, including repricing of the Applicable Margin and delivery of
guarantees by the acquirer.

H: ARTICLE 9. MISCELLANEOUS

9.1 Notices. All notices shall be in writing and delivered to the Borrower at {HALCYON_ADDR}, Attention:
Chief Financial Officer, and to the Lender at {FSNB_ADDR}, Attention: Commercial Banking - Middle Market.

9.2 Amendments. No amendment or waiver of any provision of this Agreement shall be effective unless in
writing and signed by the Lender and the Borrower.

9.3 Expenses; Indemnity. The Borrower shall pay all reasonable out-of-pocket expenses of the Lender and
shall indemnify the Lender against all losses arising out of the Loan Documents, except to the extent
resulting from the Lender's gross negligence or willful misconduct.

9.4 Governing Law. THIS AGREEMENT SHALL BE GOVERNED BY AND CONSTRUED IN ACCORDANCE WITH THE LAW OF THE
STATE OF NEW YORK.

9.5 Jurisdiction; Jury Waiver. Each party submits to the non-exclusive jurisdiction of the state and
federal courts sitting in the Borough of Manhattan, New York, New York, and WAIVES TRIAL BY JURY in any
proceeding relating to the Loan Documents.

9.6 Counterparts. This Agreement may be executed in counterparts and by electronic signature, each of
which shall be an original and all of which together shall constitute one instrument.

9.7 Successors and Assigns. No Loan Party may assign its rights or obligations hereunder without the prior
written consent of the Lender. The Lender may assign all or a portion of its rights hereunder to any
bank or financial institution.
{signatures("IN WITNESS WHEREOF, the parties have caused this Agreement to be duly executed as of the date first written above.",
            [(HALCYON, "Gregory Ashby", "Chief Financial Officer"),
             ("Halcyon Holdings LLC", "Charles Wen", "Manager"),
             (FSNB, "Allison Mercer", "Senior Vice President")])}
"""
    save_docx("03-finance/fsnb-credit-agreement.docx", body)


def escrow_draft() -> None:
    body = """
T: ESCROW AGREEMENT

C: [DRAFT - BARROW & LANE LLP - April 28, 2027]

C: DRAFT FOR DISCUSSION PURPOSES ONLY - NOT FOR EXECUTION - SUBJECT TO REVIEW BY ESCROW AGENT

This ESCROW AGREEMENT (this "Escrow Agreement") is entered into as of [__________], 2027 by and among
Meridian Industrial Holdings, Inc., a Delaware corporation ("Buyer"), Halcyon Holdings LLC, a Delaware
limited liability company ("Seller"), and [ESCROW AGENT NAME], a [national banking association]
(the "Escrow Agent").

H: RECITALS

WHEREAS, Buyer and Seller are parties to that certain Stock Purchase Agreement dated as of [May 12], 2027
(the "Purchase Agreement"), pursuant to which Buyer will acquire all of the issued and outstanding
shares of capital stock of Halcyon Precision Systems, Inc. (the "Company");

WHEREAS, the Purchase Agreement provides that at the Closing, Buyer shall deposit Twenty Million Six
Hundred Thousand Dollars ($20,600,000) (the "Escrow Amount"), representing five percent (5%) of the
Base Purchase Price of $412,000,000, with the Escrow Agent to secure certain indemnification obligations
of Seller under the Purchase Agreement; and

WHEREAS, the Escrow Agent is willing to act as escrow agent on the terms set forth herein.

NOW, THEREFORE, the parties agree as follows:

H: 1. APPOINTMENT OF ESCROW AGENT

1.1 Appointment. Buyer and Seller hereby appoint the Escrow Agent as escrow agent, and the Escrow Agent
accepts such appointment, on the terms and subject to the conditions set forth herein.

1.2 Capitalized Terms. Capitalized terms used but not defined herein have the meanings given in the
Purchase Agreement. The Escrow Agent shall not be responsible for, or chargeable with knowledge of, the
terms of the Purchase Agreement.

H: 2. ESCROW DEPOSIT

2.1 Deposit. On the Closing Date, Buyer shall deposit the Escrow Amount with the Escrow Agent by wire
transfer of immediately available funds to the account designated in Exhibit A. The Escrow Amount,
together with all interest and earnings thereon, is referred to as the "Escrow Fund."

2.2 Investment. The Escrow Agent shall invest the Escrow Fund in [a money market deposit account / U.S.
Treasury money market fund] as directed in Exhibit B, or as otherwise jointly directed in writing by
Buyer and Seller.

2.3 Tax Matters. Buyer shall be treated as the owner of the Escrow Fund for income tax purposes until
disbursed. [Seller to confirm.] Each party shall provide the Escrow Agent with a properly completed IRS
Form W-9.

H: 3. DISBURSEMENTS

3.1 Joint Written Instructions. The Escrow Agent shall disburse funds from the Escrow Fund in accordance
with joint written instructions executed by Buyer and Seller ("Joint Instructions").

3.2 Claims. If Buyer delivers to Seller and the Escrow Agent a written notice asserting a claim for
indemnification under Article [9] of the Purchase Agreement (a "Claim Notice"), Seller may object by
delivering a written objection within [thirty (30)] days. If Seller does not timely object, the Escrow
Agent shall release the claimed amount to Buyer.

3.3 Final Orders. The Escrow Agent shall disburse funds in accordance with a final, non-appealable order
of a court of competent jurisdiction delivered to it together with a certificate of counsel.

3.4 Release Date. On the date that is [eighteen (18)] months after the Closing Date (the "Release Date"),
the Escrow Agent shall release to Seller the balance of the Escrow Fund, less the aggregate amount of
all then-pending unresolved claims, which shall be retained until resolved.

H: 4. ESCROW AGENT

4.1 Duties. The duties of the Escrow Agent are purely ministerial and are limited to those expressly set
forth herein. The Escrow Agent shall not be liable for any action taken or omitted in good faith, except
for its own gross negligence or willful misconduct.

4.2 Fees. Buyer and Seller shall each pay one-half of the Escrow Agent's fees set forth in Exhibit C
[acceptance fee: $[_____]; annual administration fee: $[_____]].

4.3 Indemnification. Buyer and Seller shall jointly and severally indemnify the Escrow Agent against all
losses arising out of this Escrow Agreement, other than losses resulting from the Escrow Agent's gross
negligence or willful misconduct.

4.4 Resignation. The Escrow Agent may resign upon thirty (30) days' notice. Buyer and Seller shall jointly
appoint a successor escrow agent.

4.5 Security Procedures. The Escrow Agent shall confirm any funds transfer instruction by telephone
call-back to an authorized representative listed in Exhibit D.

4.6 Disputes; Interpleader. In the event of any disagreement among the parties resulting in adverse
claims or demands with respect to the Escrow Fund, the Escrow Agent may refuse to comply with any such
claims or demands so long as the disagreement continues, and may, at its option, file an action in
interpleader in a court of competent jurisdiction and deposit the Escrow Fund with the clerk of such
court, whereupon the Escrow Agent shall be relieved of all further obligations with respect thereto.

4.7 Limitation of Liability. In no event shall the Escrow Agent be liable for any special, indirect,
punitive or consequential damages, or for any failure or delay in performance caused by circumstances
beyond its reasonable control, including acts of God, pandemics, interruption of communications or
computer facilities, or any failure of the Federal Reserve wire system.

4.8 Reliance. The Escrow Agent may rely upon any written notice, instruction or signature that it in good
faith believes to be genuine, and may consult with counsel of its choice, and shall be fully protected in
acting in accordance with the advice of such counsel.

4.9 Know Your Customer. The parties acknowledge that, in order to comply with the USA PATRIOT Act and
other applicable anti-money laundering laws, the Escrow Agent is required to obtain, verify and record
information identifying each person who opens an account. Each of Buyer and Seller shall provide the
Escrow Agent with such information as it may reasonably request, [including beneficial ownership
certifications], not later than [five (5)] Business Days prior to the Closing Date.

4.10 Attachment of Escrow Fund. If any portion of the Escrow Fund is attached, garnished or levied upon
under any court order, or if the delivery of the Escrow Fund is stayed or enjoined by any court order,
the Escrow Agent is authorized to obey and comply with all writs, orders or decrees so entered or issued,
and shall not be liable to any party by reason of such compliance.

4.11 Tax Reporting. The Escrow Agent shall report to the Internal Revenue Service, as of each calendar
year end, all income earned from the investment of the Escrow Fund as income of [Buyer], in accordance
with Section 2.3. The Escrow Agent shall have no responsibility for the preparation or filing of any tax
return of any party.

H: 5. MISCELLANEOUS

5.1 Notices. Notices shall be given to Buyer at Meridian Industrial Holdings, Inc., [address],
Attention: General Counsel, with a copy to J. Smith; to Seller at Halcyon Holdings LLC, [address],
Attention: [__________], with a copy to Barrow & Lane LLP, Attention: James Whitfield; and to the
Escrow Agent at [__________].

5.2 Governing Law. This Escrow Agreement shall be governed by the laws of the State of Delaware.

5.3 Counterparts. This Escrow Agreement may be executed in counterparts, including by electronic
signature.

5.4 Termination. This Escrow Agreement shall terminate upon the disbursement of all funds in the Escrow
Fund.

5.5 Assignment. No party may assign this Escrow Agreement without the prior written consent of the other
parties, except that the Escrow Agent may assign this Escrow Agreement to any successor by merger or
conversion without further act.

5.6 Entire Agreement. This Escrow Agreement sets forth all of the obligations of the Escrow Agent, and no
additional obligations of the Escrow Agent shall be implied from the terms of the Purchase Agreement or
any other agreement.

Exhibit A - Wire Instructions: Bank: [__________]; ABA: [__________]; Account No.: [__________];
Reference: Halcyon / Meridian Escrow. Exhibit B - Investment Direction: [__________]. Exhibit C - Fee
Schedule: [to be provided by Escrow Agent]. Exhibit D - Authorized Representatives: Buyer: [__________];
Seller: [__________].

[Signature pages follow]

H: MERIDIAN INDUSTRIAL HOLDINGS, INC.

By: ______________________ Name: [__________] Title: [__________]

H: HALCYON HOLDINGS LLC

By: ______________________ Name: [__________] Title: [__________]

H: [ESCROW AGENT NAME], as Escrow Agent

By: ______________________ Name: [__________] Title: [__________]
"""
    save_docx("03-finance/escrow-agreement-draft.docx", body)


def build() -> None:
    certificate()
    bylaws()
    cap_table()
    board_minutes()
    credit_agreement()
    escrow_draft()
