import re, subprocess, os, sys, json
D = os.path.join(os.path.dirname(os.path.abspath(__file__)), "docket")
HAR = os.path.join(D, "NTSB - Adopted Board Report HAR-19-03-Master.PDF")

def pdf_page(path, n):
    out = subprocess.run(["pdftotext", "-layout", "-f", str(n), "-l", str(n), path, "-"],
                         capture_output=True)
    return norm(out.stdout.decode("utf-8", "replace"))

def norm(t):
    return re.sub(r"\s+", " ", t)

F = {
 "VAR": "Vehicle Automation Report-Master.PDF",
 "HP": "Human Performance Factual-Master.PDF",
 "OBR": "Onboard Image and Data Recorder - Group Chairman's Factual Report-Master.PDF",
 "OPS": "Operations Factors Group Chairman's  Factual Report-Master.PDF",
 "VEH": "Vehicle Factors Group Chariman's Factual Report-Master.PDF",
 "HWY": "Highway Group Factual Report-Master.PDF",
 "PRE": "Preliminary Report-Master.PDF",
 "INT": "Human Performance Attachment - Uber ATG Vehicle Operator Interview-Master.PDF",
 "THA": "Volvo XC90 Testing by Thatcham Research-Master.PDF",
 "GOV": "Operations Attachment - Letter From Arizonia Governor dated March 26, 2018-Master.PDF",
 "INF": "Operations Attachment - Uber Tiered Infraction Policy-Master.PDF",
 "PHP": "Human Performance Attachment - Uber ATG Mobile Phone and Driving Time Policies-Master.PDF",
 "HOV": "Human Performance Attachment - Uber ATG Vehicle Operator Hand and Foot Hovering Procedures-Master.PDF",
 "PHR": "Human Performance Attachment - Uber ATG Vehicle Operator Mobile Phone Records-Master.PDF",
 "TRL": "NTSB Technical Review Letters to Party Representatives-Master.PDF",
}

# fact id: (HAR pdf page, HAR regex, [(corpus key, pdf page, regex), ...])
C = {
 "q01.f1": (14, r"0\.02 seconds before striking the pedestrian, at a speed of 39 mph", [("PRE",3,r"speed at impact was 39 mph"),("VEH",9,r"traveling at 39 mph"),("VAR",11,r"- 0\.02 39")]),
 "q01.f2": (15, r"posted speed limit on this section of N\. Mill Avenue is 45 mph", [("HWY",2,r"posted speed limit on North Mill Avenue was 45 mph"),("PRE",1,r"posted speed limit was 45 mph")]),
 "q01.f3": (27, r"accelerate from 35 mph.*Vehicle reaches 44 mph", [("VAR",10,r"accelerate from 35 mph.*speed of 44 mph")]),
 "q01.f4": (23, r"maximum vehicle speed of 45 mph", [("VAR",7,r"maximum vehicle speed of 45 mph")]),
 "q01.f5": (28, r"right turn at Curry Road\. Deceleration plan was generated 3\.6 seconds", [("VAR",11,r"right turn at Curry Road\. The deceleration plan was generated 3\.6 seconds")]),
 "q02.f1": (13, r"first detected the pedestrian 5\.6 seconds before the crash", [("VAR",11,r"5\.6 seconds before impact"),("HP",14,r"detected an object 5\.6 seconds before the collision")]),
 "q02.f2": (27, r"Radar makes first detection of pedestrian", [("VAR",10,r"Radar makes the first detection of the"),("VAR",10,r"Classification: Vehicle - by radar")]),
 "q02.f3": (28, r"middle of where the northbound road's two left-turn lanes begin", [("VAR",11,r"middle of the two left turn lanes")]),
 "q02.f4": (29, r"alternating between vehicle, bicycle, and other", [("VAR",12,r"never classified her as a pedestrian|alternating between vehicle, bicycle, and an other"),("VAR",11,r"never")]),
 "q02.f5": (28, r"did not include consideration for jaywalking pedestrians", [("VAR",12,r"did not include a consideration for jaywalking pedestrians")]),
 "q03.f1": (34, r"negative for alcohol", [("HP",16,r"did not detect alcohol")]),
 "q03.f2": (34, r"2\.126 micrograms per milliliter .{0,30}of methamphetamine", [("HP",16,r"methamphetamine at 2\.126 ug/ml in blood")]),
 "q03.f3": (34, r"0\.25 .{0,10}g/mL of amphetamine", [("HP",16,r"amphetamine at 0\.25 ug/ml in blood")]),
 "q03.f4": (34, r"3\.1 nanograms per milliliter.{0,60}carboxylic acid.*7\.6 nanograms per gram of THC", [("HP",16,r"0\.0076 ug/g in lung but not in blood.*0\.0031 ug/ml in blood")]),
 "q03.f5": (34, r"Federal Aviation Administration Forensic Sciences Laboratory performed toxicological tests", [("HP",16,r"Federal Aviation Administration's Bioaeronautical Sciences Research Laboratory")]),
 "q04.f1": (36, r"placed a personal phone in her purse before driving, and that her company phone was on the passenger seat", [("INT",7,r"personal phone in her purse.*front passenger seat")]),
 "q04.f2": (36, r"attending to and interacting with the HMI", [("INT",6,r"looked at ipad"),("PRE",3,r"monitoring the self-driving system interface")]),
 "q04.f3": (31, r"19 minutes 12 seconds before the crash, the operator reengaged the ADS\. For the rest of the crash trip, the operator did not interact with the tablet", [("VAR",13,r"19 minutes and 12 seconds before the crash, the operator reengaged the ADS\. For the remainder of the crash trip, the operator did not interact with the tablet")]),
 "q04.f4": (36, r"continually streaming a television show between 9:16 p\.m\. and 9:59 p\.m\.", [("HP",11,r"continuously streaming video from 9:16 p\.m\. until 9:59 p\.m\.")]),
 "q04.f5": (29, r"removing a cell phone from a backpack and placing it in the bottom of the center console", [("OBR",6,r"removed a mobile device from the backpack and placed in the region of the center console of the vehicle, out of frame")]),
 "q05.f1": (25, r"greater than 7 meters per second squared .{0,20}\(0\.71 g\) or rate of deceleration \(jerk\) greater than .{0,3}5 meters per second cubed", [("VAR",9,r"greater than 7 m/s2 \(0\.71 g\) or rate of deceleration \(jerk\) greater than \+/- 5 m/s3")]),
 "q05.f2": (25, r"initiated action suppression\. That was a 1-second period during which the ADS would suppress braking.*No alert was given to the operator when action suppression was initiated", [("VAR",9,r"one-second period during which the ADS suppresses planned braking"),("PRE",2,r"The system is not designed to alert the operator")]),
 "q05.f3": (26, r"send an auditory alert to the vehicle operator while simultaneously initiating gradual vehicle slowdown\. In such circumstances, the ADS was not designed to apply maximum braking only to lessen", [("VAR",9,r"auditory warning to the vehicle operator while simultaneously initiating gradual vehicle slowdown\. In such circumstance, ADS would not apply the maximum braking to only mitigate")]),
 "q05.f4": (26, r"primary countermeasure in an emergency situation was the vehicle operator", [("VAR",9,r"primary countermeasure in such situations is the vehicle operator")]),
 "q05.f5": (24, r"monitor the driving environment and the operation of the ADS; \(2\) take control of the vehicle and intervene in emergency situations to avoid collisions; \(3\) hover with their hands above the steering wheel and their foot above the brake pedal", [("OPS",10,r"trained to \"hover\" over the steering wheel/brake pedal"),("OPS",13,r"Tag errors or near misses on the test vehicle's tablet")]),
 "q05.f6": (25, r"implemented action suppression because of concerns about false alarms", [("VAR",9,r"implemented action suppression process due to the concerns of the developmental ADS identifying false alarms")]),
 "q06.f1": (34, r"When the SUV was operated in autonomous mode .{0,40}all the Volvo ADAS components were automatically deactivated", [("VAR",13,r"autonomous mode--controlled by the ADS--all Volvo ADAS components were automatically"),("VEH",7,r"turned off by Uber when the test vehicle is operated in computer control mode and active when the vehicle is in manual mode"),("PRE",2,r"All these Volvo functions are disabled when the test vehicle is operated in computer control")]),
 "q06.f2": (34, r"operated on the same frequencies, and \(2\) the SUV's brake module had not been designed to assign priority", [("VAR",14,r"use of same frequencies; \(2\) the vehicle's brake module had not been designed to assign priority")]),
 "q06.f3": (32, r"pedestrians or bicyclists when the vehicle was traveling up to 43 mph", [("VEH",7,r"pedestrian detection component of City Safety has an effective overall speed limit of 43 mph")]),
 "q06.f4": (33, r"FCW would have alerted the driver 2\.5 seconds before impact, and that the AEB would have activated 1\.4 seconds before impact", [("VEH",10,r"approximately 2\.5 seconds time-to-contact.*1\.4 seconds TTC.*17 out of 20 variations.*less than 10 mph")]),
 "q06.f5": (33, r"simulation model assumed ideal sensor operation", [("VEH",10,r"ideal sensor data and functionality were used")]),
 "q06.f6": (53, r"standard 2017 Volvo XC90, equipped with AEB, was able to avoid striking the crash dummy or to significantly reduce", [("THA",5,r"avoiding a collision with the pedestrian.*reduced the speed to 37km/h")]),
 "q07.f1": (46, r"Executive Order 2015-09 \(effective August 25, 2015\)\. The executive order permitted testing and operation of an automated vehicle regardless of whether a person was inside", [("HP",18,r"regardless of whether the operator is physically present in the vehicle or is providing direction remotely"),("OPS",23,r"Executive Order 2015-09 was enacted")]),
 "q07.f2": (46, r"only requirement pertaining to ADS operation was that someone--located either inside or outside the vehicle--should direct the vehicle's movement if necessary", [("HP",18,r"an operator shall have the ability to direct the vehicle's movement if assistance is required")]),
 "q07.f3": (46, r"On March 1, 2018, the Arizona governor authorized Executive Order 2018-04", [("HP",19,r"On March 1, 2018, the governor of Arizona authorized Executive Order 2018-04.*Prior to operating a fully autonomous vehicle in the state, a company must submit a written statement")]),
 "q07.f4": (41, r"On March 26--8 days after the crash-- Arizona's governor instructed ADOT to suspend ATG's privileges", [("VAR",14,r"On March 26--eight days after the crash--Arizona Governor suspended ATG's privileges"),("OPS",24,r"on March 26, 2018 the Governor of Arizona suspended Uber's ability")]),
 "q07.f5": (41, r"On March 19, 2018, immediately after the crash, ATG stopped testing ADS-equipped vehicles on public roads in all its operational centers", [("VAR",14,r"on March 19, 2018, ATG stopped testing of ADS-equipped vehicles on public roads in all operational centers")]),
 "q08.f1": (39, r"most grievous level--critical--included infractions that put people at risk, such as taking drugs or using a phone while operating a vehicle\. Critical infractions resulted in termination", [("HP",4,r"Any physical mobile device usage/ interaction while the vehicle is in motion"),("OPS",9,r"any physical use of cell phone or electronic device")]),
 "q08.f2": (39, r"employees did not sign or receive a copy of a policy pertaining specifically to cell phone use", [("OPS",7,r"cell phone policy was not however a standalone policy and ATG did not have a written record indicating that the accident driver had acknowledged")]),
 "q08.f3": (40, r"18 vehicle operators who had violated the company's cell phone policy\. Nine were given remedial training, and nine were terminated", [("HP",12,r"18 VOs who violated its cell phone policy\. Nine VOs were sent for remedial training and 9 were fired")]),
 "q08.f4": (39, r"ATG could not document the frequency of spot-checks", [("HP",4,r"unable to supply investigators with documents or logs that revealed if and when spot checks were performed")]),
 "q08.f5": (35, r"had not been reprimanded at any time during her employment\. She received a reward for her overall performance in fourth quarter 2017", [("OPS",9,r"had received this award for her overall performance for the 4th quarter of 2017.*did not receive any disciplinary actions")]),
 "q08.f6": (39, r"cell phone policy was reviewed with vehicle operators during their first week of training", [("OPS",7,r"cell phone policy was reviewed during the initial phase of training for the accident driver the week of June 12, 2017")]),
 "q09.f1": (27, r"Radar makes first detection of pedestrian.*\(classified as vehicle\)", [("VAR",10,r"- 5\.6 .*Classification: Vehicle - by radar")]),
 "q09.f2": (27, r"Object's classification alternates.*between vehicle and other.*tracking history is unavailable.*Classification: Bicycle--by lidar", [("VAR",10,r"classification alternates.*tracking history is unavailable.*Classification: Bicycle - by lidar")]),
 "q09.f3": (28, r"-1\.5 .{0,10}Classification: Other--by lidar.*ADS generates motion plan around object \(maneuver to right of object\)", [("VAR",11,r"Classification: Unknown - by lidar.*- 1\.5")]),
 "q09.f4": (28, r"-1\.2 .*situation becomes hazardous \(emergency situation\)\. - Action suppression begins", [("VAR",11,r"- 1\.2 .*Action suppression begins")]),
 "q09.f5": (28, r"Action suppression ends 1 second after it.*initiates plan for gradual vehicle slowdown.*Auditory alert indicates", [("VAR",11,r"Action suppression ends 1 second after it begins.*An auditory alert was presented to indicate that the controlled slowdown")]),
 "q09.f6": (28, r"-0\.02 39\.0 -- Vehicle operator takes control of steering wheel, disengaging ADS\. Impact 0\.7 37 -- Vehicle operator brakes", [("VAR",11,r"- 0\.02 39 Vehicle operator takes control of the steering wheel, disengaging the ADS\. Impact 0\.7 37 Vehicle operator brakes")]),
 "q10.f1": (36, r"continually streaming a television show between 9:16 p\.m\. and 9:59 p\.m\.", [("HP",11,r"continuously streaming video from 9:16 p\.m\. until 9:59 p\.m\.")]),
 "q10.f2": (30, r"During the 31\.5 minutes when the SUV was moving.*34 percent of her time gazing down toward the bottom of the center console", [("OBR",4,r"moving was 31 minutes and 33\.37 seconds"),("OBR",5,r"approximately 34\.1% of the time")]),
 "q10.f3": (30, r"maximum continuous duration of the operator's downward gaze was 26\.5 seconds\. That occurred on the same section of N\. Mill Avenue where the crash occurred", [("OBR",5,r"maximum duration the VO diverted her gaze downward was 26\.47 seconds.*where the accident would later occur on the VO's next circuit")]),
 "q10.f4": (30, r"looked toward the bottom of the center console 23 different times", [("OBR",5,r"classified as \"downward\" 23 times")]),
 "q10.f5": (30, r"began glancing down toward the bottom of the center console 6 seconds before impact, where she retained her gaze for the next 5 seconds\. She returned her gaze to the road about 1 second before impact", [("HP",7,r"glanced away from the forward view for 5\.3 seconds"),("HWY",11,r"driver is looking forward at 0\.50 seconds before impact")]),
 "q10.f6": (31, r"19 minutes 25 seconds before the crash, the system alerted the operator that the ADS was disengaging", [("VAR",13,r"19 minutes and 25 seconds before the crash, the system alerted the operator that ADS was disengaging")]),
 "q11.f1": (24, r"monitor the driving environment and the operation of the ADS; \(2\) take control of the vehicle and intervene in emergency situations to avoid collisions", [("OPS",13,r"be ready to take control of the vehicle at any time an intervention was necessary"),("HP",2,r"continuously monitor the safe operation of the vehicle when the SDS is activated")]),
 "q11.f2": (36, r"continually streaming a television show", [("HP",11,r"continuously streaming video from 9:16 p\.m\. until 9:59 p\.m\.")]),
 "q11.f3": (30, r"34 percent of her time gazing down.*retained her gaze for the next 5 seconds", [("OBR",5,r"34\.1%"),("HP",7,r"5\.3 seconds")]),
 "q11.f4": (37, r"When the SUV was 637 feet from the impact site, the officer reported being able to see the exemplar pedestrian", [("HP",10,r"saw the actor at a minimum of 637\.3 feet"),("HWY",10,r"visible to the driver at 637\.7 feet")]),
 "q11.f5": (37, r"Exercise due care to avoid colliding with any pedestrian on any roadway.*shall not view a broadcast television image or a visual image from an image display device", [("HP",17,r"Exercise due care to avoid colliding with any pedestrian on any roadway.*shall not view a broadcast television image"),("HWY",9,r"shall not view a broadcast television image")]),
 "q11.f6": (54, r"HMI data show that immediately preceding the crash, the HMI did not present any alerts and that no tags were entered", [("VAR",13,r"did not interact with the tablet, and the HMI did not present any information that required the operator's input"),("INT",6,r"looked at ipad")]),
 "q12.f1": (28, r"never classified her as a pedestrian.*did not include consideration for jaywalking pedestrians", [("VAR",12,r"did not include a consideration for jaywalking pedestrians"),("VAR",8,r"tracking history of that object is no longer considered")]),
 "q12.f2": (26, r"not designed to apply maximum braking only to lessen the severity of a collision", [("VAR",9,r"ADS would not apply the maximum braking to only mitigate the collision")]),
 "q12.f3": (32, r"Because ATG disengaged the Volvo ADASs during ATG ADS operation, the Volvo ADASs were not active at the time of the crash", [("VEH",7,r"turned off by Uber when the test vehicle is operated in computer control mode"),("VEH",10,r"17 out of 20 variations")]),
 "q12.f4": (41, r"During September.{1,3}October 2017, ATG consolidated the responsibilities of two vehicle operators into that of a single operator.*switched to that of primary/single operator on October 25, 2017", [("OPS",14,r"In fall of 2017 ATG decided to phase out the co-pilot role.*transitioned to single operator operations on October 25, 2017")]),
 "q12.f5": (38, r"ATG did not have a corporate safety division or a dedicated safety manager.*did not have a formal safety plan or a standardized operations procedure", [("OPS",5,r"did not have a standalone operational safety division or safety manager\. Additionally, ATG did not have a formal safety plan, a standardized operations procedure")]),
 "q12.f6": (39, r"vehicle operator in the crash had not submitted to any preemployment, random, or reasonable-suspicion drug testing\. Further, despite its policies, ATG did not require the operator to submit to a drug test after the crash", [("OPS",8,r"accident driver was not subject to any pre-employment, random, reasonable suspicion, or post-accident drug tests")]),
 "q13.f1": (17, r"nearest crosswalks to the crash site are 380 feet north, at the intersection with Curry Road", [("HWY",2,r"approximately 380 feet south of the crosswalk at the intersection")]),
 "q13.f2": (16, r"X-shaped, red-brick configuration, which at the time of the crash had the appearance of a pathway.*four signs prohibiting pedestrian crossing.*USE CROSSWALK plaque", [("PRE",1,r"brick landscaping in the shape of an X\. Four signs at the edges of the brick median, facing toward the roadway, warn pedestrians to use the crosswalk"),("HWY",5,r"X-shaped red-brick configuration\. The design gave the appearance of a pathway")]),
 "q13.f3": (37, r"A pedestrian crossing a roadway at any point other than within a marked crosswalk or within an unmarked crosswalk at an intersection shall yield the right-of-way", [("HWY",9,r"shall yield the right-of-way to all vehicles on the roadway"),("HP",17,r"shall yield the right-of-way to all vehicles on the roadway")]),
 "q13.f4": (29, r"dark coat\. Her bicycle is red and does not have side reflectors on either wheel.*headlight beam is directed perpendicular to the roadway", [("OBR",8,r"dark coat.*did not appear to have reflectors on either wheel.*perpendicular"),("PRE",3,r"bicycle did not have any side reflectors")]),
 "q13.f5": (29, r"About 1 second before the collision, the pedestrian is seen looking over her right shoulder toward the SUV", [("OBR",8,r"About 1 second prior to impact, the pedestrian looked over her right shoulder toward the vehicle")]),
 "q13.f6": (34, r"2\.126 micrograms per milliliter", [("HP",16,r"methamphetamine at 2\.126 ug/ml in blood")]),
 "q14.f1": (71, r"probable cause of the crash in Tempe, Arizona, was the failure of the vehicle operator to monitor the driving environment and the operation of the automated driving system because she was visually distracted throughout the trip by her personal cell phone", []),
 "q14.f2": (71, r"\(1\) inadequate safety risk assessment procedures, \(2\) ineffective oversight of vehicle operators, and \(3\) lack of adequate mechanisms for addressing operators' automation complacency--all a consequence of its inadequate safety culture", []),
 "q14.f3": (71, r"the impaired pedestrian's crossing of N\. Mill Avenue outside a crosswalk, and \(2\) the Arizona Department of Transportation's insufficient oversight of automated vehicle testing", []),
 "q14.f4": (69, r"driver licensing, experience, or knowledge of the automated driving system operation; \(2\) vehicle operator substance impairment or fatigue; or \(3\) mechanical condition of the vehicle", []),
 "q14.c1": (None, None, [("PRE",4,r"as the NTSB determines the probable cause"),("TRL",1,r"focus on the factual comments only, and not analysis of the case")]),
}

cache = {}
def get(path, n):
    k = (path, n)
    if k not in cache:
        cache[k] = pdf_page(path, n)
    return cache[k]

bad = 0
for fid, (hp, hre, cl) in C.items():
    msgs = []
    if hp:
        t = get(HAR, hp)
        if not re.search(hre, t, re.S):
            msgs.append(f"HAR pdf {hp} MISS")
        # printed page number check (body pages)
    for key, pg, rx in cl:
        t = get(os.path.join(D, F[key]), pg)
        if not re.search(rx, t, re.S):
            msgs.append(f"{key} p{pg} MISS: {rx[:60]}")
    if msgs:
        bad += 1
        print(fid, "; ".join(msgs))
    else:
        print(fid, "ok")
print("BAD", bad)
