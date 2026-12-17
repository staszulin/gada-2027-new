import test from 'node:test';
import assert from 'node:assert/strict';
import {parsePhones, branchPhones, localPhone, telUrl, whatsappUrl, etaIL, delayMessage, agentContact} from '../src/driverLinks.ts';
test('reads Israeli numbers in every usual form',()=>{
 assert.equal(localPhone('04-6324829'),'046324829');
 assert.equal(localPhone('050 974 3318'),'0509743318');
 assert.equal(localPhone('+972-50-9743318'),'0509743318');
 assert.equal(localPhone('123'),null);
});
test('labels and merchandisers come from the words before each number',()=>{
 const p=parsePhones('דני מנהל 050-1234567, סדרן יוסי 052-7654321');
 assert.deepEqual(p.map(x=>[x.label,x.phone,x.merchandiser]),[['דני מנהל','0501234567',false],['סדרן יוסי','0527654321',true]]);
 assert.deepEqual(parsePhones('לפרוק ברמפה אחורית'),[]);
 assert.deepEqual(parsePhones(''),[]);
});
test('branch phone field first, then notes, with no repeats',()=>{
 const p=branchPhones({phone:'04-6324829',note:'שער אחורי, סדרן משה 052-1111111, 04-6324829'});
 assert.deepEqual(p.map(x=>x.phone),['046324829','0521111111']);
 assert.deepEqual(branchPhones({phone:'',note:''}),[]);
});
test('links only open the dialer or WhatsApp with the message ready',()=>{
 assert.equal(telUrl('0501234567'),'tel:0501234567');
 assert.equal(whatsappUrl('שלום','0501234567',true),'whatsapp://send?phone=972501234567&text=%D7%A9%D7%9C%D7%95%D7%9D');
 assert.equal(whatsappUrl('hi',null,true),'whatsapp://send?text=hi');
 assert.equal(whatsappUrl('hi',null,false),'https://web.whatsapp.com/send?text=hi');
});
test('delay message names the branch and the new time in Israel',()=>{
 assert.equal(etaIL(30,new Date('2026-12-17T06:00:00Z')),'08:30');
 assert.equal(delayMessage('מקס סטוק צפת',60,'09:15'),'שלום, כאן הנהג של המשלוח למקס סטוק צפת. אנחנו מתעכבים בכשעה, ונגיע בערך ב-09:15. סליחה על העיכוב ותודה על הסבלנות.');
});
test('agent button only when a valid agent phone is saved',()=>{
 assert.deepEqual(agentContact({agentName:' אריאל ',agentPhone:'050-1234567'}),{name:'אריאל',phone:'0501234567',display:'050-1234567'});
 assert.deepEqual(agentContact({agentPhone:'+972 52 7654321'}),{name:'',phone:'0527654321',display:'+972 52 7654321'});
 assert.equal(agentContact({agentName:'אריאל',agentPhone:''}),null);
 assert.equal(agentContact({agentName:'אריאל',agentPhone:'123'}),null);
 assert.equal(agentContact({}),null);
});
