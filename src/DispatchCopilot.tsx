import { useState } from 'react';
import { sharedDestinations, isReadinessQuestion } from './copilotAudit';
type Stop = {name:string; city:string; address:string; gps?:string; eta:string; wait:number; euro:boolean; merch:boolean};
type Props = {day:string; truck:string; pallets:number; km:number; stops:Stop[]; returns:number; nextDay:boolean};
export default function DispatchCopilot(p:Props) {
 const [question,setQuestion]=useState('סיכום לפני יציאה');
 const [asked,setAsked]=useState(false);
 const missing=p.stops.filter(s=>!s.address.trim());
 const merch=p.stops.filter(s=>s.merch);
 const euro=p.stops.filter(s=>s.euro);
 const waits=p.stops.filter(s=>s.wait>0);
 const q=question.trim().replace(/[\u0591-\u05C7]/g,'').replace(/\s+/g,' ');
 const summary=[`יום ${p.day} | ${p.truck} | ${p.pallets}/10 משטחים | ${p.stops.length} תחנות | כ-${p.km} ק״מ`,p.pallets>10?`חריגה של ${p.pallets-10} משטחים: יש לשנות שיבוץ לפני העמסה.`:'אין חריגה מקיבולת המשטחים.',missing.length?'כתובות חסרות: '+missing.map(s=>s.name).join(', '):'אין כתובות ריקות במסלול.',p.nextDay?'אזהרה: המסלול גולש ליום הבא.':'',`סדרנים: ${merch.length} | יורו: ${euro.length} | החזרות: ${p.returns}`].filter(Boolean);
 const rules: {match:RegExp; lines:string[]}[] = [
 {match:/צ.?יטה|קרטונ/,lines:['צ׳יטה מיועדת לקרטונים בלבד. ממיינים הזמנות לערוץ זה, ללא ניהול או מעקב משלוחים.','הזמנות צ׳יטה אינן חלק ממסלול המשאיות או מקיבולת המשטחים.']},
 {match:/קבלן|משאית נוספת/,lines:['המשאית הראשית זמינה תמיד; קבלן מוזמן רק לפי צורך ובאישור מנהל.','קיבולת כל משאית היא 10 משטחים. מעל 10 ביום יש לבחון פיצול, שינוי יום או קבלן. גם שעות פתיחה ומרחקים משפיעים.','אין לי כאן את סך ההזמנות בכל המשאיות והימים, ולכן איני יכול לקבוע אם נדרש קבלן.']},
 {match:/שבוע|שינוי יום|יום חלוקה/,lines:['לוח החלוקה הוא ראשון עד חמישי, עם עמודת צ׳יטה נפרדת.','יום החלוקה הקבוע הוא ברירת המחדל. ניתן לשנות ידנית לפני העמסה, לאחר בדיקת קיבולת ושעות קבלה.']},
 {match:/לא סופק|אספקה חלקית|סטטוס/,lines:['אספקה לסניף היא מלאה או לא סופקה. אין אספקה חלקית.','אם לא סופק, יש לתעד סיבה. אין לסמן סופק לפני השלמת האספקה.']},
 {match:/חתימה|מוקדם/,lines:['אפשר לתעדף סניף שמאושר להשארה מוקדמת ללא חתימה, בכפוף להנחיות הסניף ולתנאי הקבלה. אין להניח שכל סניף מאפשר זאת.']},
 {match:/פקק|תנועה|כביש|ניווט/,lines:['המסלול הוא המלצה לפי הנתונים הקיימים. אין כאן אימות תנועה חיה, מגבלות גובה, משקל או גישה למשאית.','לפני נסיעה יש לבדוק ניווט מתאים למשאית, חסימות ותנאי דרך.']},
 {match:/החזר/,lines:[`במסלול הנבחר יש ${p.returns} תחנות עם החזרות לפי הנתונים הקיימים.`,'יש לבדוק מקום פנוי, מסמכים ואבטחת המטען גם לאחר איסוף החזרות.']},
 {match:/בטיחות|קשיר|משקל/,lines:['יש לבדוק משקל כולל ועומסי סרנים, יציבות וקשירת מטען לפי הוראות הרכב והדין.','10 משטחים הם מגבלת תכנון עסקית ולא אישור למשקל חוקי. אין לצאת עם מטען לא מאובטח.']},
 {match:/וואטסאפ|הודעה/,lines:merch.length?['טיוטה לבדיקה לפני שליחה:', 'שלום, זמני ההגעה המשוערים לחלוקה:',...merch.map(s=>s.name+' — '+s.eta),'הזמנים משוערים ועשויים להשתנות. יש לאמת נמען לפני שליחה.']:['אין דרישות סדרן במסלול הנבחר.']},
 {match:/כתובת|כתובות/,lines:missing.length?['כתובות חסרות:',...missing.map(s=>s.name),'יש להשלים ולאמת לפני יציאה.']:['אין כתובות ריקות במסלול. אין בכך אימות שהכתובות נכונות.']}
 ];
 const duplicates=sharedDestinations(p.stops);
 const audit=[...summary,...duplicates.map(s=>'יעד ניווט משותף לבדיקה: '+s.name+' — '+(s.gps&&s.gps.trim()?'GPS '+s.gps.trim():s.address+', '+s.city)),...waits.map(s=>'המתנה: '+s.name+' — '+s.wait+' דקות'),...merch.map(s=>'לתאם סדרן: '+s.name+' — '+s.eta),...euro.map(s=>'לוודא יורו: '+s.name),'יש לאמת כניסות ספקים ושעות קבלה לפני יציאה.'];
 const matchedRules=rules.filter(x=>x.match.test(q));
 let answer=summary;
 if(isReadinessQuestion(q)) answer=audit;
 else if(matchedRules.length) answer=Array.from(new Set(matchedRules.flatMap(rule=>rule.lines)));
 else if(/סדרן|סדרנים/.test(q)) answer=merch.length?merch.map(s=>s.name+' — '+s.eta+' (משוער)'):['אין תחנות עם דרישת סדרן בקו הנבחר.'];
 else if(/יורו/.test(q)) answer=euro.length?euro.map(s=>s.name):['אין דרישת יורו בקו הנבחר.'];
 else if(/המתנה|פתיחה/.test(q)) answer=waits.length?waits.map(s=>s.name+': '+s.wait+' דקות משוערות'):['לא חושבה המתנה לפתיחה בקו הנבחר.'];
 else if(/סדר העמסה|העמסה/.test(q)) answer=[...(p.pallets>10?['חריגה מקיבולת: אין להתחיל העמסה לפני תיקון.']:[]),...p.stops.slice().reverse().map((s,i)=>(i+1)+'. '+s.name)];
 else if(/מסלול|תחנות/.test(q)) answer=p.stops.map((s,i)=>(i+1)+'. '+s.name+' — '+s.eta);
 else if(!/^(סיכום לפני יציאה|סיכום|קיבולת|כמה משטחים|משטחים)[?？]?$/.test(q)) answer=['אין לי ידע מאומת מספיק לענות על השאלה הזאת. אפשר לבחור פעולה מוצעת.'];
 return <section className="agent-box" dir="rtl"><h3>GADA Copilot</h3><small>בסיס ידע לוגיסטי של GADA • תשובות מקומיות • ללא שינוי הזמנות</small><div style={{display:'flex',flexWrap:'wrap',gap:6,margin:'10px 0'}}>{['בדיקת מוכנות','סיכום לפני יציאה','סדרנים','משטחי יורו','המתנה לפתיחה','סדר העמסה','מסלול','קבלן','צ׳יטה','וואטסאפ','בטיחות','כתובות'].map(x=><button type="button" className="btn btn-sm" key={x} onClick={()=>{setQuestion(x);setAsked(true)}}>{x}</button>)}</div><form onSubmit={e=>{e.preventDefault();setAsked(true)}}><label>שאלה על הקו<input value={question} maxLength={200} onChange={e=>{setQuestion(e.target.value);setAsked(false)}} /></label><button className="btn btn-gold" type="submit">בדוק</button></form>{asked&&<div role="status" style={{marginTop:10}}>{answer.length?answer.map((line,i)=><div key={i}>{line}</div>):'אין תחנות בקו הנבחר.'}<small>זמני הגעה משוערים, ללא תנועה חיה או אימות מגבלות משאית.</small></div>}</section>;
}
