import { useState } from 'react';
type Stop = {name:string; address:string; eta:string; wait:number; euro:boolean; merch:boolean};
type Props = {day:string; truck:string; pallets:number; km:number; stops:Stop[]; returns:number; nextDay:boolean};
export default function DispatchCopilot(p:Props) {
 const [question,setQuestion]=useState('סיכום לפני יציאה');
 const [asked,setAsked]=useState(false);
 const missing=p.stops.filter(s=>!s.address.trim());
 const merch=p.stops.filter(s=>s.merch);
 const euro=p.stops.filter(s=>s.euro);
 const waits=p.stops.filter(s=>s.wait>0);
 const q=question.trim();
 const summary=[`יום ${p.day} | ${p.truck} | ${p.pallets}/10 משטחים | ${p.stops.length} תחנות | כ-${p.km} ק״מ`,p.pallets>10?`חריגה של ${p.pallets-10} משטחים: יש לשנות שיבוץ לפני העמסה.`:'אין חריגה מקיבולת המשטחים.',missing.length?'כתובות חסרות: '+missing.map(s=>s.name).join(', '):'אין כתובות ריקות במסלול.',p.nextDay?'אזהרה: המסלול גולש ליום הבא.':'',`סדרנים: ${merch.length} | יורו: ${euro.length} | החזרות: ${p.returns}`].filter(Boolean);
 let answer=summary;
 if(/סדרן|סדרנים/.test(q)) answer=merch.length?merch.map(s=>s.name+' — '+s.eta+' (משוער)'):['אין תחנות עם דרישת סדרן בקו הנבחר.'];
 else if(/יורו/.test(q)) answer=euro.length?euro.map(s=>s.name):['אין דרישת יורו בקו הנבחר.'];
 else if(/המתנה|פתיחה/.test(q)) answer=waits.length?waits.map(s=>s.name+': '+s.wait+' דקות משוערות'):['לא חושבה המתנה לפתיחה בקו הנבחר.'];
 else if(/סדר העמסה|העמסה/.test(q)) answer=[...(p.pallets>10?['חריגה מקיבולת: אין להתחיל העמסה לפני תיקון.']:[]),...p.stops.slice().reverse().map((s,i)=>(i+1)+'. '+s.name)];
 else if(/מסלול|תחנות/.test(q)) answer=p.stops.map((s,i)=>(i+1)+'. '+s.name+' — '+s.eta);
 else if(!/סיכום|יציאה|קיבולת|משטחים/.test(q)) answer=['השאלה אינה נתמכת במנוע המקומי. בחר אחת מהפעולות המוצעות.'];
 return <section className="agent-box" dir="rtl"><h3>GADA Copilot</h3><small>עוזר תפעולי מקומי • ללא שליחת נתונים או שינוי הזמנות</small><div style={{display:'flex',flexWrap:'wrap',gap:6,margin:'10px 0'}}>{['סיכום לפני יציאה','סדרנים','משטחי יורו','המתנה לפתיחה','סדר העמסה','מסלול'].map(x=><button type="button" className="btn btn-sm" key={x} onClick={()=>{setQuestion(x);setAsked(true)}}>{x}</button>)}</div><form onSubmit={e=>{e.preventDefault();setAsked(true)}}><label>שאלה על הקו<input value={question} maxLength={200} onChange={e=>{setQuestion(e.target.value);setAsked(false)}} /></label><button className="btn btn-gold" type="submit">בדוק</button></form>{asked&&<div role="status" style={{marginTop:10}}>{answer.length?answer.map((line,i)=><div key={i}>{line}</div>):'אין תחנות בקו הנבחר.'}<small>זמני הגעה משוערים, ללא תנועה חיה או אימות מגבלות משאית.</small></div>}</section>;
}
