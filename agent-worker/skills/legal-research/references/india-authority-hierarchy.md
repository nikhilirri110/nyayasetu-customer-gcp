# India authority hierarchy

Use this for any matter governed by Indian law. Pair it with the
`case-law-researcher-in` subagent (Indian Kanoon) and, for statute text,
`verify_indian_statute_section`. Confirm any specific rule stated here against a
retrieved judgment before relying on it in advice or a filing.

## 1. Court structure

- **Supreme Court of India** — apex court. Under Article 141 of the Constitution, the
  law declared by the Supreme Court binds all courts in India. Appellate (civil,
  criminal, constitutional), original (Article 32 writs; inter-state disputes), and
  advisory jurisdiction. Special Leave Petitions under Article 136 are the usual route
  up from High Courts.
- **High Courts** — one per state or group of states/UTs (25 at present; confirm).
  Writ jurisdiction under Article 226 (wider than Article 32), supervisory jurisdiction
  under Article 227, appellate jurisdiction over district courts and many tribunals,
  and original jurisdiction in some (Bombay, Calcutta, Delhi, Madras, Himachal Pradesh)
  for civil suits above a pecuniary threshold.
- **District and subordinate courts** — District Judge / Additional District Judge
  (civil and sessions), Civil Judge (Senior / Junior Division), Chief Judicial and
  Judicial Magistrates. Commercial Courts and Commercial Divisions of High Courts under
  the Commercial Courts Act, 2015 for commercial disputes above the specified value.
- **Tribunals** — NCLT/NCLAT (company law, insolvency), ITAT (income tax), CAT
  (service matters), NGT (environment), consumer commissions (District / State /
  National), DRT/DRAT (debt recovery), among others. Appeals from most run to a High
  Court or directly to the Supreme Court as their statute provides.

## 2. What binds whom

| Forum | Bound by | Persuasive |
|---|---|---|
| District / subordinate courts and tribunals | Supreme Court (Art. 141); the High Court with territorial jurisdiction over them | Other High Courts |
| High Court (single judge) | Supreme Court; Division Bench and larger benches of the same High Court | Other High Courts; coordinate single-judge benches (should be followed or referred, not disregarded) |
| High Court (Division Bench) | Supreme Court; larger benches of the same High Court | Coordinate Division Benches (follow or refer to a larger bench); other High Courts |
| Supreme Court (bench) | Larger benches of the Supreme Court; benches of equal strength as a matter of judicial discipline (a bench that disagrees refers the question to a larger bench) | Foreign judgments, especially English and Commonwealth courts, on common-law questions |

Key conventions:
- **Larger-bench rule.** A decision of a larger bench prevails over a smaller bench on
  the same point, regardless of date. Bench strength is therefore part of the citation
  analysis — note it (2-judge, 3-judge, Constitution Bench of 5+).
- **Conflicting decisions of coordinate benches.** The later decision does not
  automatically prevail; the usual course is a reference to a larger bench. When the
  research reveals a conflict, say so and identify any subsequent larger-bench
  resolution.
- **Per incuriam.** A decision rendered in ignorance of a binding statute or precedent
  may be treated as not binding. This is a narrow doctrine; assert it only where a later
  judgment has so held.
- **Obiter of the Supreme Court** carries significant weight in the High Courts and
  below, though it is not binding under Article 141 in the strict sense.
- **Ratio vs. observations.** Read the judgment for the ratio decidendi; headnotes and
  Indian Kanoon snippets are not the holding.

## 3. Statute currency — the 2024 criminal-law transition

From 1 July 2024:
- the Indian Penal Code, 1860 is replaced by the **Bharatiya Nyaya Sanhita, 2023 (BNS)**;
- the Code of Criminal Procedure, 1973 by the **Bharatiya Nagarik Suraksha Sanhita, 2023
  (BNSS)**;
- the Indian Evidence Act, 1872 by the **Bharatiya Sakshya Adhiniyam, 2023 (BSA)**.

Consequences for research:
- Offences committed before 1 July 2024 continue to be governed by the IPC, and
  proceedings pending on that date generally continue under the CrPC (subject to the
  savings and transitional provisions, which should be read from the retrieved text).
- Section numbers did not carry across. Always give the successor provision when
  citing an IPC/CrPC/Evidence Act section for post-transition conduct, and say which
  regime applies and why (date of offence / date of proceedings).
- Indian Kanoon and India Code both still serve the repealed text; a successful fetch
  says nothing about currency. When `verify_indian_statute_section` returns a currency
  warning, act on it.

Other currency points: the Arbitration and Conciliation Act, 1996 has been amended
several times (2015, 2019, 2021) and further amendment has been proposed; the Digital
Personal Data Protection Act, 2023 is in force in stages under rules notified by the
Central Government; company, insolvency, and tax statutes are amended annually. State
the version relied on.

## 4. Citation forms

- **SCC** (Supreme Court Cases) is the most widely used reporter: *Name v. Name*, (2019)
  3 SCC 123. Older Supreme Court cases are also cited to AIR (All India Reporter): AIR
  1973 SC 1461. High Court cases: AIR [year] [Court abbreviation] [page], or the
  court's own series (e.g. Bom CR, DLT, MLJ).
- **Neutral citations** are now assigned by the Supreme Court and most High Courts:
  2023 INSC 123 (Supreme Court); 2023:DHC:1234 (Delhi High Court); 2023:BHC-AS:1234
  (Bombay); patterns vary. Give the neutral citation whenever the retrieved document
  shows one — it is court-issued and reporter-independent.
- Indian Kanoon document URLs (`indiankanoon.org/doc/<id>/`) are acceptable as the
  source marker in chat; in a filing, cite the reporter or neutral citation, and only
  one that appears in the retrieved text.
- Pinpoint to paragraph numbers, which Indian judgments carry, rather than page
  numbers.

## 5. Weighing persuasive material

1. Other High Courts, weighted by bench strength and recency.
2. Supreme Court observations in a different context.
3. English and Commonwealth decisions on common-law doctrines (contract, tort,
   equity) — still routinely cited, but Indian statutory departures (for example the
   Indian Contract Act, 1872, Section 27 on restraint of trade) control.
4. Law Commission of India reports and Parliamentary Standing Committee reports for
   legislative purpose.
5. Commentaries (Mulla, Pollock & Mulla, Ratanlal & Dhirajlal, Sarkar) to frame a
   doctrine, never as the authority for a rule a judgment states.

## 6. Forum-specific reminders

- Writ jurisdiction (Articles 32 and 226) is discretionary; alternative-remedy and
  delay objections are routine and should be anticipated.
- Limitation is governed by the Limitation Act, 1963 and special statutes; state the
  applicable article and confirm from retrieved text.
- Commercial Courts Act matters have mandatory pre-institution mediation (subject to
  urgent-relief exceptions) and strict pleading timelines — confirm current provisions.
- Stamp duty and registration can affect admissibility of an instrument; flag them in
  any transactional research.
