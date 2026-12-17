// FICTIONAL demo matter for the knowledge graph: State v. Raman (Savannah, GA).
// Every person, company, number and event here is invented. The documents are
// written to disagree with each other the way real records do (clock skew, a
// signal in flash mode that the crash report missed, a witness nobody
// interviewed) so the graph has something real to find.
export const DEMO_DOCS: { file: string; title: string; doc_type: string; folder: string; summary: string; text: string }[] = [
  {
    file: 'Uniform Traffic Citation SPD-26-118402.md', title: 'Uniform Traffic Citation SPD-26-118402', doc_type: 'Uniform Traffic Citation', folder: 'charging',
    summary: 'Citation charging Priya Raman with failure to obey a traffic control device (O.C.G.A. § 40-6-20) at Abercorn St and DeRenne Ave on 06/14/2026, issued by Cpl. Luis Ortega; arraignment 10/22/2026.',
    text: `# GEORGIA UNIFORM TRAFFIC CITATION, SUMMONS AND ACCUSATION

Citation No.: SPD-26-118402
Agency: Savannah Police Department, Traffic Unit
Court: Recorder's Court of Chatham County, 225 Montgomery Street, Savannah, GA 31401

## Driver
Name: Priya Raman
Address: 412 East 52nd Street, Savannah, GA 31405
License: Georgia Class C, No. 058-221-904
Vehicle: 2022 Honda Civic, silver, GA tag RTK-4418

## Offense
Date: 06/14/2026
Time: 18:47
Location: Abercorn Street at DeRenne Avenue, Savannah, Chatham County

Charge: Failure to obey traffic control device, O.C.G.A. § 40-6-20.

Officer narrative: Driver entered intersection southbound on Abercorn St against a steady red signal and was struck by a vehicle travelling eastbound on DeRenne Ave.

Crash involved: Yes. Injury: Yes (minor).

## Summons
You are hereby summoned to appear at the Recorder's Court of Chatham County on 10/22/2026 at 1:30 PM for arraignment. Failure to appear may result in suspension of your driver's license.

Issuing officer: Cpl. Luis Ortega, Badge 4471, Savannah Police Department
`,
  },
  {
    file: 'Crash Report 26-061488.md', title: 'Georgia Motor Vehicle Crash Report 26-061488', doc_type: 'Police Crash Report', folder: 'police',
    summary: 'Crash report by Cpl. Luis Ortega recording the collision at 18:47 with signals "functioning normally", no independent witnesses, and Raman as the driver who disregarded the signal.',
    text: `# GEORGIA MOTOR VEHICLE CRASH REPORT

Agency: Savannah Police Department
Agency Report No.: 26-061488
Investigating officer: Cpl. Luis Ortega, Badge 4471
Date of crash: 06/14/2026
Time of crash: 18:47
Time officer arrived: 18:52
Location: Intersection of Abercorn Street and DeRenne Avenue, Savannah, Chatham County, Georgia
Traffic control: Traffic signal. Signals functioning normally at time of crash.
Weather: Clear. Road surface: Dry. Light: Daylight.

## Unit 1
Driver: Priya Raman, DOB 03/09/1994
Vehicle: 2022 Honda Civic, GA tag RTK-4418, southbound on Abercorn Street
Damage: Driver side, severe. Towed by Coastal Tow & Recovery.
Injuries: Complaint of pain, left wrist. Transported by Chatham EMS to Memorial Health University Medical Center.

## Unit 2
Driver: Travis Coleman, DOB 11/22/1987
Vehicle: 2019 Ford F-150, black, GA tag PWB-7730, eastbound on DeRenne Avenue
Owner: Coleman Landscaping LLC
Damage: Front end, moderate. Driven from scene.
Insurance: Peach State Mutual Insurance Company, Policy PSM-44-0917723

## Narrative
Unit 1 was travelling southbound on Abercorn Street. Unit 2 was travelling eastbound on DeRenne Avenue. Driver of Unit 2 stated he had a green light and that Unit 1 entered the intersection on a red light. Driver of Unit 1 stated she did not see the other vehicle before impact. The front of Unit 2 struck the driver side of Unit 1 in the intersection.

No independent witnesses were located at the scene. Unit 1 driver was cited for O.C.G.A. § 40-6-20, failure to obey traffic control device.

Contributing factor: Unit 1, disregarded traffic signal.

Reporting officer: Cpl. Luis Ortega, 4471. Supervisor review: Sgt. Andrea Pike, 06/16/2026.
`,
  },
  {
    file: 'CAD Event Chronology CEC-2606-14-3391.md', title: 'CAD Event Chronology CEC-2606-14-3391', doc_type: '911 Dispatch Log', folder: 'police',
    summary: 'Chatham Emergency Communications dispatch log: first 911 call at 18:41:12 from Denise Whitfield reporting the lights "all blinking"; second call from Kwame Asante with dashcam; officer on scene 18:52.',
    text: `# CHATHAM EMERGENCY COMMUNICATIONS: CAD EVENT CHRONOLOGY

Event No.: CEC-2606-14-3391
Event type: Motor vehicle crash with injury
Location: ABERCORN ST / DERENNE AVE, SAVANNAH
Date: 06/14/2026

18:41:12 911 call received from caller DENISE WHITFIELD, cellular. Caller reports two-vehicle crash, "pickup truck hit a small car, woman hurt".
18:41:40 Caller states lights at intersection "are all blinking".
18:42:05 Chatham EMS Medic 7 dispatched.
18:42:30 SPD unit 4471 (Ortega) dispatched.
18:44:10 Second 911 call, caller KWAME ASANTE, states he has dashcam video of the crash.
18:49:55 Medic 7 on scene.
18:52:20 SPD unit 4471 on scene.
19:06:45 Medic 7 transporting one patient to Memorial Health University Medical Center.
19:31:00 Coastal Tow & Recovery on scene for vehicle 1.
19:58:30 SPD unit 4471 clear.

Call-back numbers and caller information are retained in the CAD system and available by records request.
`,
  },
  {
    file: 'Witness Statement Denise Whitfield.md', title: 'Witness Statement of Denise Whitfield', doc_type: 'Witness Statement', folder: 'witnesses',
    summary: 'Eyewitness at the bus stop: signals were flashing (red for DeRenne, yellow for Abercorn), the pickup ran the flashing red without slowing, and she overheard the pickup driver say he "can\'t get another ticket".',
    text: `# WITNESS STATEMENT

Name: Denise Whitfield
Address: 1180 East DeRenne Avenue, Apt 4B, Savannah, GA 31406
Date of statement: 06/19/2026
Taken by: Morgan Ellis, Investigator, Ashford Keane LLP

I was waiting at the Chatham Area Transit bus stop on the north side of DeRenne Avenue, just west of Abercorn Street, at about 6:40 in the evening on Saturday June 14, 2026.

I noticed the traffic lights at the intersection were not working normally. The lights facing DeRenne were blinking red and the lights facing Abercorn were blinking yellow. There was a city truck parked by the signal box on the corner earlier that evening.

A black pickup truck came east on DeRenne. It did not stop at the blinking red light. It did not even slow down. A silver car was already in the intersection going south on Abercorn and the truck hit the driver side of the car.

I called 911 right away. The woman in the silver car was crying and holding her arm. The man from the truck got out and walked around his truck and was on his phone. I heard him say to someone on the phone "I can't get another ticket, not now."

No police officer spoke with me at the scene. I left after the ambulance arrived because my bus came. I gave my name to the 911 operator.

I declare that this statement is true and correct to the best of my knowledge.

Signed: Denise Whitfield
`,
  },
  {
    file: 'Dashcam Review Log Asante.md', title: 'Dashcam Footage Review Log (Asante)', doc_type: 'Evidence Review Log', folder: 'witnesses',
    summary: 'Investigator review of Kwame Asante\'s dashcam: signals flashing throughout, city truck at the controller cabinet, pickup passes the stop line without braking; adjusted collision time about 18:39:45.',
    text: `# DASHCAM FOOTAGE REVIEW LOG

Source: Front dashcam, 2021 Toyota Camry, operated by Kwame Asante (rideshare driver)
File: ASANTE_20260614_1838.mp4 (provided by Kwame Asante on 06/20/2026 by email)
Reviewed by: Morgan Ellis, Investigator, Ashford Keane LLP, 06/21/2026
Camera clock: Device timestamp overlay, verified against the phone clock on 06/21/2026 as 2 minutes 10 seconds fast.

18:41:31 Asante vehicle stopped westbound on DeRenne Ave at Abercorn St. Signal heads facing DeRenne are flashing red. Signal heads facing Abercorn visible at an angle, flashing yellow.
18:41:44 City of Savannah utility truck visible parked at the northeast corner beside the signal controller cabinet, cabinet door open.
18:41:52 Silver sedan enters intersection southbound on Abercorn at moderate speed.
18:41:54 Black pickup truck, eastbound on DeRenne, passes the stop line without braking. No brake lights visible.
18:41:55 Pickup truck strikes the driver side of the silver sedan.
18:42:30 Pickup driver exits vehicle, uses mobile phone.

Adjusted to actual time (overlay minus 2:10), the collision occurred at approximately 18:39:45.

Note: The footage shows the signals in flashing mode for the entire clip (18:38:00 to 18:44:00 overlay time).
`,
  },
  {
    file: 'Signal Work Order WO-26-0614-117.md', title: 'Signal Maintenance Work Order WO-26-0614-117', doc_type: 'Public Record (Traffic Engineering)', folder: 'public-records',
    summary: 'City of Savannah Traffic Engineering record: the Abercorn/DeRenne signal was in flash mode from 18:20 to 19:05 on 06/14/2026 (flashing yellow Abercorn, flashing red DeRenne) while the controller was replaced.',
    text: `# CITY OF SAVANNAH, TRAFFIC ENGINEERING DEPARTMENT
## Signal Maintenance Work Order

Work order: WO-26-0614-117
Intersection: Abercorn St / DeRenne Ave (Signal ID 0342)
Date: 06/14/2026
Crew: Signal Technician Harold Nguyen, Unit TE-12
Reason: Controller malfunction reported by Savannah Police Department dispatch at 17:55.

18:12 Crew on site. Controller unresponsive, conflict monitor fault logged.
18:20 Intersection placed in FLASH MODE: flashing yellow for Abercorn St (main street), flashing red for DeRenne Ave (side street).
18:25 to 19:02 Controller replaced with spare unit (Econolite Cobalt, serial EC-99812).
19:05 Normal signal operation restored. Timing plan 4 verified.

Technician notes: Intersection was in flash mode from 18:20 to 19:05. A crash occurred in the intersection during the work; SPD on scene. Crew was not asked for a statement.

Records produced in response to Open Records Act request ORA-26-2231 submitted by Ashford Keane LLP.
`,
  },
  {
    file: 'Client Email Raman 2026-06-17.md', title: 'Client Email from Priya Raman (June 17)', doc_type: 'Client Correspondence', folder: 'correspondence',
    summary: 'Client\'s account: lights were blinking yellow on Abercorn, the truck ran the blinking red; she told the officer so but he did not record it; she mentions the bus stop witness and a stopped car.',
    text: `From: Priya Raman
To: Jordan Smith, Ashford Keane LLP
Date: 06/17/2026 9:14 PM
Subject: My accident on Abercorn and the ticket

Hi Jordan,

Thank you for taking my call. Here is what happened, as best I remember.

I was driving home south on Abercorn around 6:40 on Saturday. The lights at DeRenne were blinking yellow on my side, so I slowed down and looked, and then went through. A black truck came from my left on DeRenne and hit my door. I never saw it slow down.

When the officer came he asked me if I saw the truck and I said I did not see it until it hit me because it came so fast, and that the truck ran the blinking red. He did not write down the part about the blinking lights. He told me the other driver said he had a green light. The lights were not green for anybody, they were all blinking.

There was a woman at the bus stop who saw it and was on the phone with 911. There was also a car stopped on the other side of DeRenne.

My wrist is broken and I am in a cast for six weeks. The other driver's insurance, Peach State Mutual, called me and said I was at fault because of the police report. I have the court date on October 22.

I also remember the other driver saying something about his license on the phone.

Thanks,
Priya
`,
  },
  {
    file: 'Peach State Mutual Denial Letter.md', title: 'Peach State Mutual Claim Denial Letter', doc_type: 'Insurer Correspondence', folder: 'correspondence',
    summary: 'Adjuster Ryan Holt denies Raman\'s claim relying solely on the crash report ("signals functioning normally") and the insured\'s statement, and reserves subrogation of $6,850.',
    text: `PEACH STATE MUTUAL INSURANCE COMPANY
Claims Department, 3300 Peachtree Road NE, Atlanta, GA 30326

July 8, 2026

Ms. Priya Raman
412 East 52nd Street
Savannah, GA 31405

Re: Claim No. PSM-C-26-558104
Our insured: Coleman Landscaping LLC / Travis Coleman
Date of loss: June 14, 2026

Dear Ms. Raman:

We have completed our liability investigation of the above claim. Based on the Georgia Motor Vehicle Crash Report prepared by the Savannah Police Department (Report No. 26-061488), which states that the traffic signals were functioning normally and that you disregarded a red signal, and on the statement of our insured, we have determined that you were solely responsible for this collision.

Accordingly, we respectfully deny your claim for property damage and bodily injury. We further reserve the right to seek recovery from you for damage to our insured's vehicle, estimated at $6,850.00.

If you have additional information you believe we should consider, please send it to the undersigned within 30 days.

Sincerely,

Ryan Holt
Senior Liability Adjuster
Peach State Mutual Insurance Company
`,
  },
  {
    file: 'ER Discharge Summary Memorial Health.md', title: 'ER Discharge Summary, Memorial Health', doc_type: 'Medical Record', folder: 'medical',
    summary: 'Raman arrived by EMS at 19:18 with a nondisplaced left distal radius fracture; triage recorded her saying "The lights were blinking and a truck came through and hit me."',
    text: `# MEMORIAL HEALTH UNIVERSITY MEDICAL CENTER
## Emergency Department Discharge Summary

Patient: Priya Raman
DOB: 03/09/1994
Arrival: 06/14/2026 19:18 by Chatham EMS Medic 7
Discharge: 06/14/2026 23:40
Attending: Dr. Elena Vasquez, MD

Chief complaint: Left wrist pain after motor vehicle collision, driver, struck on driver side.

Findings: X-ray shows nondisplaced fracture of the left distal radius. Contusion left shoulder. No head injury. No loss of consciousness.

Treatment: Splint applied. Referred to orthopedics. Short arm cast placed at follow-up 06/16/2026, expected 6 weeks.

Patient statement recorded at triage: "The lights were blinking and a truck came through and hit me."

Work status: No use of left hand for 6 weeks.

Charges for this visit: $4,212.00
`,
  },
  {
    file: 'Driver History Travis Coleman.md', title: 'Certified Driver History of Travis Coleman', doc_type: 'DDS Driver History', folder: 'public-records',
    summary: 'Coleman\'s record: prior speeding and following-too-closely convictions, a February stop-sign citation, and a license suspension from 05/01/2026 to 07/02/2026, so his license was suspended on the day of the crash.',
    text: `# GEORGIA DEPARTMENT OF DRIVER SERVICES
## Certified Driver History (7 year)

Driver: Travis Coleman
DOB: 11/22/1987
License class: C
Obtained: 08/04/2026 by subpoena in Raman v. Coleman Landscaping LLC, State Court of Chatham County, Civil Action STCV26-01877

09/12/2023 Conviction: Speeding 19 mph over, O.C.G.A. § 40-6-181. 3 points.
01/30/2025 Conviction: Following too closely, O.C.G.A. § 40-6-49. 3 points.
02/14/2026 Citation: Failure to stop at stop sign, O.C.G.A. § 40-6-72.
05/01/2026 License SUSPENDED: failure to appear, Recorder's Court of Chatham County, citation of 02/14/2026.
07/02/2026 Suspension lifted, reinstatement fee paid.

Status as of report date: Valid.
Points in last 24 months: 6.
`,
  },
  {
    file: 'Notice of Arraignment RC-26-T-044719.md', title: 'Notice of Arraignment RC-26-T-044719', doc_type: 'Court Notice', folder: 'court',
    summary: 'Recorder\'s Court notice setting arraignment of State v. Priya Raman on 10/22/2026 at 1:30 PM; option to transfer to State Court for jury trial.',
    text: `# RECORDER'S COURT OF CHATHAM COUNTY
## Notice of Arraignment

State of Georgia v. Priya Raman
Case No.: RC-26-T-044719
Citation No.: SPD-26-118402
Charge: O.C.G.A. § 40-6-20, Failure to obey traffic control device

You are notified to appear for arraignment on October 22, 2026 at 1:30 PM, Courtroom B, 225 Montgomery Street, Savannah, Georgia.

At arraignment you may enter a plea of guilty, not guilty or nolo contendere. If you plead not guilty the case will be set for bench trial. You may request a jury trial by transferring the case to the State Court of Chatham County.

Counsel of record: Jordan Smith, Ashford Keane LLP

Clerk of Court: T. Whitaker
Issued: September 2, 2026
`,
  },
];
