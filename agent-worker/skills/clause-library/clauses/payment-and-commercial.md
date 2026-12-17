# Payment And Commercial clauses

Each clause is a starting point: conform defined terms ("Fees", "Services", "Customer", "Provider"), section numbers, and cross-references to the agreement before use.

## Fees and Payment Terms

- **id:** `payment-terms-net-30`
- **category:** payment
- **description:** Standard invoicing and net-30 payment with late interest and taxes carve-out.
- **tags:** payment, fees, invoice, net 30, late fee, interest, taxes
- **When to use / negotiation notes:** Provider-friendly default is net 30 with interest at 1.5% per month; customers push for net 45–60, a dispute carve-out, and a cap on interest. Check usury limits in the governing-law state before setting an interest rate above 1%–1.5% per month.

**Text**

Customer shall pay Provider the fees set forth in each Order Form or Statement of Work (the "Fees"). Unless otherwise stated in the applicable Order Form, Provider shall invoice Customer monthly in arrears, and Customer shall pay each undisputed invoice within thirty (30) days after the invoice date. Amounts not paid when due shall accrue interest at the lesser of one and one-half percent (1.5%) per month or the maximum rate permitted by applicable law, from the due date until paid in full. Fees are exclusive of all sales, use, value-added, withholding, and similar taxes, which Customer shall pay or reimburse (other than taxes on Provider's net income).

**Variant — Customer-friendly (net 45, good-faith dispute right)**

Customer shall pay each undisputed invoice within forty-five (45) days after receipt. Customer may withhold payment of any amount it disputes in good faith, provided that Customer notifies Provider in writing of the basis for the dispute before the due date and pays all undisputed amounts when due. The Parties shall work in good faith to resolve any disputed amount within thirty (30) days of the notice. Provider shall not suspend the Services on account of a good-faith payment dispute.

**Variant — Milestone payments**

Fees shall be payable in the milestone installments set forth in the Statement of Work. Each installment shall become due upon Customer's written acceptance of the corresponding Deliverable in accordance with Section [ACCEPTANCE], which acceptance shall not be unreasonably withheld or delayed; a Deliverable that Customer has not rejected in writing within ten (10) business days after delivery shall be deemed accepted.

## Price Adjustment

- **id:** `price-adjustment-annual`
- **category:** payment
- **description:** Permits an annual fee increase on renewal, capped by a percentage or CPI.
- **tags:** price increase, escalation, renewal, CPI, cap
- **When to use / negotiation notes:** Customers want a hard cap (3%–5%) and advance notice; providers want CPI-plus. Tie the increase to renewal only, never mid-term.

**Text**

Provider may increase the Fees effective as of the start of each Renewal Term by providing written notice to Customer at least sixty (60) days before the end of the then-current term, provided that no such increase shall exceed the greater of (a) five percent (5%) of the Fees in effect immediately before the increase and (b) the percentage increase in the Consumer Price Index for All Urban Consumers (U.S. City Average, All Items) published by the U.S. Bureau of Labor Statistics for the most recent twelve (12) month period for which data is available.

## Expenses

- **id:** `expenses-reimbursable`
- **category:** payment
- **description:** Reimbursement of pre-approved, reasonable out-of-pocket expenses at cost.
- **tags:** expenses, reimbursement, travel, receipts, pre-approval

**Text**

Customer shall reimburse Provider for reasonable, documented, out-of-pocket travel and other expenses incurred in performing the Services, provided that such expenses (a) are approved in advance in writing by Customer, (b) comply with Customer's then-current travel and expense policy made available to Provider, and (c) are invoiced at actual cost without markup, accompanied by receipts for any single item exceeding twenty-five dollars ($25).

## Most Favored Nation

- **id:** `most-favored-nation`
- **category:** payment
- **description:** Customer receives pricing no less favorable than that offered to similarly situated customers.
- **tags:** MFN, most favored, pricing parity, best price
- **When to use / negotiation notes:** Strongly customer-favorable and hard to administer. Providers should narrow to "similarly situated" customers by volume, term, and product, exclude pilots/promotions, and limit the remedy to a prospective price match. Consider antitrust exposure for dominant providers.

**Text**

Provider represents and covenants that the Fees charged to Customer for the Services are, and during the Term shall remain, no less favorable than the fees Provider charges any other customer for substantially similar services purchased in substantially similar volumes and on substantially similar terms. If Provider offers such a customer more favorable pricing, Provider shall promptly notify Customer and the Fees shall be reduced to match such pricing prospectively from the date the more favorable pricing became effective.

## Exclusivity

- **id:** `exclusivity`
- **category:** commercial
- **description:** One party agrees not to engage competitors for the covered services during the term.
- **tags:** exclusivity, exclusive, sole provider, non-circumvention
- **When to use / negotiation notes:** Define the scope (territory, product, channel) tightly and add a performance condition (minimum volumes or service levels) that releases exclusivity if unmet. Check competition-law limits on duration, particularly in the EU and India.

**Text**

During the Term and within the Territory, Customer shall purchase all of its requirements for [PRODUCT/SERVICE CATEGORY] exclusively from Provider and shall not, directly or indirectly, purchase, license, or otherwise obtain substantially similar products or services from any third party; provided that this Section shall cease to apply if Provider fails to meet the Minimum Service Levels in any two (2) consecutive calendar quarters.

**Variant — Mutual / non-circumvention**

Neither Party shall, during the Term and for twelve (12) months thereafter, circumvent the other Party by directly or indirectly contracting with any customer, supplier, or partner first introduced to it by the other Party in connection with this Agreement for the purpose of obtaining the products or services that are the subject of this Agreement, without the introducing Party's prior written consent.

## Audit Rights

- **id:** `audit-rights`
- **category:** commercial
- **description:** Right to audit the other party's records to verify fees, compliance, or usage.
- **tags:** audit, inspection, records, compliance, verification
- **When to use / negotiation notes:** Limit frequency (once per 12 months), require notice and business hours, bound the look-back period, keep auditors under confidentiality, and shift audit cost only if the underpayment exceeds a threshold (commonly 5%).

**Text**

Licensee shall maintain complete and accurate records relating to its use of the Licensed Materials and the calculation of all amounts payable hereunder for a period of three (3) years after the period to which they relate. Not more than once in any twelve (12) month period, upon at least fifteen (15) business days' prior written notice and during normal business hours, Licensor or an independent auditor engaged by Licensor and bound by written confidentiality obligations may inspect and copy such records for the sole purpose of verifying Licensee's compliance with this Agreement. Licensee shall promptly pay any underpayment revealed by the audit, together with interest under Section [PAYMENT]. If the underpayment exceeds five percent (5%) of the amounts due for the audited period, Licensee shall also reimburse Licensor for the reasonable cost of the audit.

## Order of Precedence

- **id:** `order-of-precedence`
- **category:** commercial
- **description:** Resolves conflicts between the master agreement, order forms, and attachments.
- **tags:** precedence, conflict, hierarchy, order form, exhibit, SOW
- **When to use / negotiation notes:** Decide whether an order form may override the master terms; providers usually allow it only where the order form expressly references the section being overridden.

**Text**

In the event of any conflict or inconsistency among the following documents, the conflict shall be resolved in the following order of precedence: (a) the body of this Agreement; (b) any Data Processing Addendum; (c) the applicable Order Form or Statement of Work; and (d) any other exhibit, schedule, or attachment; provided that an Order Form may modify the body of this Agreement solely with respect to that Order Form and only where it expressly identifies the Section being modified.
