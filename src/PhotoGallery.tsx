// Gallery of pallet photos: pick a chain, then a branch, and see its photos by day, newest first.
import { useEffect, useMemo, useState } from 'react';
import { branchPhotos, galleryIndex, type PhotoLog } from './photoLog';

const DAY_NAMES = ['ראשון', 'שני', 'שלישי', 'רביעי', 'חמישי', 'שישי', 'שבת'];

function dayLabel(iso: string): string {
  const [y, m, d] = iso.split('-').map(Number);
  const wd = new Date(Date.UTC(y, m - 1, d)).getUTCDay();
  return `יום ${DAY_NAMES[wd]} · ${String(d).padStart(2, '0')}/${String(m).padStart(2, '0')}/${y}`;
}

function shortDay(at: string): string {
  const [y, m, d] = at.slice(0, 10).split('-');
  return `${d}/${m}/${y}`;
}

function Thumb(props: { photoKey: string; alt: string; load: (key: string) => Promise<string | null> }) {
  const [src, setSrc] = useState<string | null | undefined>(undefined);
  useEffect(() => {
    let alive = true;
    props.load(props.photoKey).then((d) => alive && setSrc(d));
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [props.photoKey]);
  if (src) return <img src={src} alt={props.alt} />;
  return <span className="gal-ph">{src === null ? 'לא זמינה' : '…'}</span>;
}

export default function PhotoGallery(props: {
  log: PhotoLog;
  branches: { id: string; name: string; city: string; chain: string }[];
  note: string;
  load: (key: string) => Promise<string | null>;
  onOpen: (key: string, title: string) => void;
}) {
  const [chain, setChain] = useState<string | null>(null);
  const [branchId, setBranchId] = useState<string | null>(null);
  const index = useMemo(() => galleryIndex(props.log, props.branches), [props.log, props.branches]);
  const current = index.find((c) => c.chain === chain) ?? null;
  const branch = current?.branches.find((b) => b.id === branchId) ?? null;
  const days = useMemo(() => (branchId ? branchPhotos(props.log, branchId) : []), [props.log, branchId]);

  const back = () => {
    if (branchId) setBranchId(null);
    else setChain(null);
  };

  return (
    <div className="card gallery">
      <h2>🖼 גלריית משטחים</h2>
      <p className="muted">תמונות נשמרות חודשיים מיום הצילום ואז נמחקות לבד. כדי למחוק תמונה לפני כן, פתחו אותה ולחצו 🗑 מחק.</p>
      {props.note && <p className="muted">{props.note}</p>}
      {(current || branch) && (
        <div className="gal-path">
          <button type="button" className="btn btn-sm" onClick={back}>→ חזרה</button>
          <span>
            <b>{current?.chain}</b>
            {branch && ` · ${branch.name}`}
          </span>
        </div>
      )}

      {!current && (index.length === 0 ? (
        <p className="muted">עוד אין תמונות משטחים. הן יופיעו כאן אחרי שהנהג יצלם משטח במסך הנהג.</p>
      ) : (
        <div className="gal-list">
          {index.map((c) => (
            <button type="button" key={c.chain} className="gal-item" onClick={() => setChain(c.chain)}>
              <b>{c.chain}</b>
              <small>{c.branches.length} סניפים · {c.count} תמונות</small>
            </button>
          ))}
        </div>
      ))}

      {current && !branch && (
        <div className="gal-list">
          {current.branches.map((b) => (
            <button type="button" key={b.id} className="gal-item" onClick={() => setBranchId(b.id)}>
              <b>{b.name}</b>
              <small>{[b.city, `${b.count} תמונות`, `אחרונה ${shortDay(b.last)}`].filter(Boolean).join(' · ')}</small>
            </button>
          ))}
        </div>
      )}

      {branch && days.map((d) => (
        <section key={d.day} className="gal-day">
          <h3>{dayLabel(d.day)}</h3>
          <div className="gal-grid">
            {d.photos.map((p) => (
              <button type="button" key={p.key} className="gal-tile" onClick={() => props.onOpen(p.key, `${branch.name} · ${shortDay(d.day)}`)}>
                <Thumb photoKey={p.key} alt={`משטח ${branch.name}`} load={props.load} />
                {p.time && <small>{p.time}</small>}
              </button>
            ))}
          </div>
        </section>
      ))}
    </div>
  );
}
