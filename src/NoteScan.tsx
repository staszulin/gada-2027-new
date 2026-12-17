import { useRef, useState } from 'react';
import { branchesInCityOf, findBranchesInText, nameKnown, noteCustomerName, readNotePhoto, type ScanBranch, type ScanMatch } from './noteScan';

type Props<B extends ScanBranch> = {
  branches: B[];
  aliases?: Record<string, string[]>;
  /** 'order': show what was read and let him tap the right branch. 'load': mark the stop on this line as loaded. */
  mode: 'order' | 'load';
  onPick: (b: B) => void;
  /** load mode: takes back an automatic mark when he taps another branch instead */
  onUndo?: (b: B) => void;
  /** load mode: the branches on the line being loaded */
  lineIds?: Set<string>;
  hint?: (b: B) => string;
  /** saves the name written on the note as a nickname of the branch, so the next note is found by it */
  onLearn?: (b: B, name: string) => void;
};

export default function NoteScan<B extends ScanBranch>({ branches, aliases, mode, onPick, onUndo, lineIds, hint, onLearn }: Props<B>) {
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [matches, setMatches] = useState<ScanMatch<B>[]>([]);
  const [msg, setMsg] = useState('');
  const [text, setText] = useState('');
  const [showText, setShowText] = useState(false);
  const [autoPicked, setAutoPicked] = useState<B | null>(null);
  // the name on the note, offered as a nickname of the branch that was picked
  const [learn, setLearn] = useState<{ branch: B; name: string; saved: boolean } | null>(null);

  function offerLearn(b: B, read: string) {
    const name = noteCustomerName(read);
    setLearn(onLearn && name && !nameKnown(name, b.name, aliases?.[b.id]) ? { branch: b, name, saved: false } : null);
  }

  function reset() {
    setMatches([]);
    setMsg('');
    setText('');
    setShowText(false);
    setAutoPicked(null);
    setLearn(null);
  }

  async function onFile(file: File | undefined) {
    if (!file) return;
    reset();
    setBusy(true);
    try {
      const read = await readNotePhoto(file);
      setText(read);
      if (mode === 'order') {
        const found = findBranchesInText(read, branches, aliases);
        if (found.length) {
          setMatches(found);
          setMsg('זה מה שקראתי מהתעודה. לחיצה על הסניף הנכון מכניסה אותו ללוח:');
          return;
        }
        const inCity = branchesInCityOf(read, branches);
        setMatches(inCity.map((b) => ({ branch: b, score: 0 })));
        setMsg(inCity.length ? 'לא זיהיתי את הרשת, אבל קראתי את העיר. איזה סניף?' : 'לא זיהיתי סניף בצילום. נסה צילום חד וישר של הראש של התעודה, או הקלד רשת ועיר.');
        return;
      }
      const onLine = findBranchesInText(read, branches.filter((b) => lineIds?.has(b.id)), aliases);
      const sure = onLine.length > 0 && (onLine.length === 1 || onLine[0].score > onLine[1].score);
      if (sure) {
        onPick(onLine[0].branch);
        setAutoPicked(onLine[0].branch);
        offerLearn(onLine[0].branch, read);
        setMsg(`✅ ${onLine[0].branch.name} סומן כנטען`);
        setMatches(onLine.slice(1));
        return;
      }
      if (onLine.length > 1) {
        setMatches(onLine);
        setMsg('לא בטוח איזה מהם. לחיצה על הסניף הנכון מסמנת אותו כנטען:');
        return;
      }
      const elsewhere = findBranchesInText(read, branches, aliases);
      if (elsewhere.length) {
        setMsg(`⚠️ ${elsewhere[0].branch.name} לא בקו הזה. לא סימנתי כלום.`);
        return;
      }
      // only the city was read: offer this line's branches in that city, he taps to mark
      const inCity = branchesInCityOf(read, branches.filter((b) => lineIds?.has(b.id)));
      setMatches(inCity.map((b) => ({ branch: b, score: 0 })));
      setMsg(inCity.length ? 'לא זיהיתי את הרשת, אבל קראתי את העיר. לחיצה על הסניף הנכון מסמנת אותו כנטען:' : 'לא זיהיתי סניף בצילום. נסה צילום חד וישר, או סמן ביד ברשימה.');
    } catch {
      setMsg('הקריאה נכשלה. בשימוש הראשון צריך אינטרנט כדי להוריד את קורא העברית. נסה שוב.');
    } finally {
      setBusy(false);
      if (input.current) input.current.value = '';
    }
  }

  return (
    <div className="note-scan">
      <input
        ref={input}
        type="file"
        accept="image/*"
        capture="environment"
        hidden
        onChange={(e) => onFile(e.target.files?.[0])}
      />
      <button type="button" className="btn btn-sm" disabled={busy} onClick={() => input.current?.click()}>
        {busy ? '⏳ קורא את התעודה…' : '📷 צלם תעודת משלוח'}
      </button>
      {msg && <div className="qa-count">{msg}</div>}
      {matches.length > 0 && (
        <div className="qa-results">
          {mode === 'load' && msg.startsWith('✅') && <div className="qa-count">לא זה? אפשר לבחור:</div>}
          {matches.map((m) => (
            <button
              key={m.branch.id}
              type="button"
              className="qa-item"
              onClick={() => {
                if (autoPicked && onUndo) onUndo(autoPicked);
                setAutoPicked(null);
                onPick(m.branch);
                offerLearn(m.branch, text);
                setMatches([]);
                setMsg(mode === 'load' ? `✅ ${m.branch.name} סומן כנטען` : '');
              }}
            >
              <b>{m.branch.name}</b>
              <span>
                {m.branch.city}
                {m.branch.address ? ` • ${m.branch.address}` : ''}
              </span>
              {hint && <em>{hint(m.branch)}</em>}
            </button>
          ))}
        </div>
      )}
      {learn && (
        <button
          type="button"
          className="btn btn-xs"
          disabled={learn.saved}
          onClick={() => {
            onLearn?.(learn.branch, learn.name);
            setLearn({ ...learn, saved: true });
          }}
        >
          {learn.saved ? `✅ "${learn.name}" נשמר ככינוי של ${learn.branch.name}` : `💾 לשמור "${learn.name}" ככינוי של ${learn.branch.name}`}
        </button>
      )}
      {text && (
        <button type="button" className="btn btn-xs" onClick={() => setShowText(!showText)}>
          {showText ? 'הסתר מה נקרא' : 'מה נקרא מהצילום'}
        </button>
      )}
      {showText && <pre className="note-scan-text">{text}</pre>}
    </div>
  );
}
