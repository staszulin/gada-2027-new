import { useState } from 'react';
import { agentContact, branchPhones, delayMessage, etaIL, telUrl, whatsappUrl } from './driverLinks';

const DELAYS = [30, 45, 60, 90];

// Driver screen, one stop not yet marked: call the branch and a ready WhatsApp "we're late" message.
// Opens the dialer or WhatsApp only; the driver presses Send. Reads the branch's phone field and any
// number written in its notes; changes nothing.
export default function DriverContactRow({
  branch,
}: {
  branch: { name: string; phone?: string; note?: string; agentName?: string; agentPhone?: string };
}) {
  const [open, setOpen] = useState(false);
  const [minutes, setMinutes] = useState(30);
  const phones = branchPhones(branch);
  const merch = phones.filter((p) => p.merchandiser);
  const agent = agentContact(branch);
  const mobile = /Android|iPhone|iPad|iPod/i.test(navigator.userAgent);
  const text = open ? delayMessage(branch.name, minutes, etaIL(minutes)) : '';
  const linkProps = mobile ? {} : { target: '_blank', rel: 'noreferrer' };
  return (
    <div className="drv-contact">
      <div className="drv-contact-btns">
        {phones.slice(0, 3).map((p) => (
          <a key={p.phone} className="btn btn-xs drv-call" href={telUrl(p.phone)}>
            📞 {p.label || 'התקשר'} <span dir="ltr">{p.display}</span>
          </a>
        ))}
        {agent && (
          <a className="btn btn-xs drv-call drv-agent" href={telUrl(agent.phone)}>
            📞 חייג לסוכן{agent.name ? ` ${agent.name}` : ''}
          </a>
        )}
        <button type="button" className={`btn btn-xs drv-late ${open ? 'on' : ''}`} onClick={() => setOpen(!open)}>
          ⏱ מתעכב
        </button>
      </div>
      {open && (
        <div className="drv-late-box">
          <div className="drv-late-mins">
            {DELAYS.map((m) => (
              <button key={m} type="button" className={`pill ${minutes === m ? 'active' : ''}`} onClick={() => setMinutes(m)}>
                {m === 60 ? 'שעה' : m === 90 ? 'שעה וחצי' : `${m} דק׳`}
              </button>
            ))}
          </div>
          <div className="drv-late-text">{text}</div>
          <div className="drv-contact-btns">
            {merch.map((p) => (
              <a key={p.phone} className="btn btn-xs btn-done" href={whatsappUrl(text, p.phone, mobile)} {...linkProps}>
                📲 וואטסאפ ל{p.label || p.display}
              </a>
            ))}
            {phones.length > 0 && merch.length === 0 && (
              <a className="btn btn-xs btn-done" href={whatsappUrl(text, phones[0].phone, mobile)} {...linkProps}>
                📲 וואטסאפ לסניף
              </a>
            )}
            <a className="btn btn-xs btn-done" href={whatsappUrl(text, null, mobile)} {...linkProps}>
              📲 וואטסאפ, לבחור למי
            </a>
          </div>
          <small>ההודעה נפתחת בוואטסאפ, ואתה לוחץ שלח.</small>
        </div>
      )}
      {phones.length === 0 && <small className="drv-nophone">אין טלפון לסניף. אפשר להוסיף בעריכת הסניף.</small>}
    </div>
  );
}
