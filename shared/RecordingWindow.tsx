import { useEffect, useState } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';

type Strip = { names: string[]; paths: string[]; range: number };
const samplesPerWindow = 1250;

function drawWindow(lines: string[], tick: number): Strip {
  const header = lines[0].split(',').map(name => name.trim());
  const offset = header.length - 8;
  const names = header.slice(offset);
  const start = 1 + tick * samplesPerWindow;
  const rows = lines.slice(start, start + samplesPerWindow)
    .map(line => line.split(',').slice(offset).map(Number));
  if (rows.length !== samplesPerWindow || rows.some(row => row.length !== 8 || row.some(v => !Number.isFinite(v)))) {
    throw new Error('invalid window');
  }
  // Remove the per-channel mean for display only. All rows share the same scale.
  const channels = names.map((_, i) => {
    const mean = rows.reduce((sum, row) => sum + row[i], 0) / rows.length;
    return rows.map(row => row[i] - mean);
  });
  const peak = Math.max(...channels.map(values => Math.max(...values.map(Math.abs))));
  const range = Math.max(1, Math.ceil(peak));
  const paths = channels.map((values, i) => values.map((v, x) =>
    (x ? 'L' : 'M') + x + ',' + (24 + 48 * i - 21 * v / range).toFixed(2)).join(''));
  return { names, paths, range };
}

export function RecordingWindow({ file, quality, marks, time }: {
  file: File; quality: boolean[]; marks: number[]; time: (s: number) => string;
}) {
  const [tick, setTick] = useState(marks.length ? Math.ceil(marks[0] / 5) - 1 : 0);
  const [lines, setLines] = useState<string[]>();
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let active = true;
    file.text().then(text => {
      if (active) setLines(text.split(/\r\n?|\n/));
    }).catch(() => { if (active) setFailed(true); });
    return () => { active = false; };
  }, [file]);

  if (failed) return <p role="alert">Không mở được sóng gốc từ tệp đã chọn.</p>;
  if (!lines) return <p>Đang đọc sóng gốc…</p>;
  let strip: Strip;
  try { strip = drawWindow(lines, tick); }
  catch { return <p role="alert">Không đọc được đoạn này từ tệp gốc.</p>; }
  return (
    <div className="rr-window">
      <div className="rr-controls">
        <button type="button" aria-label="Lùi 5 giây" disabled={tick === 0} onClick={() => setTick(tick - 1)}><ChevronLeft size={18} /></button>
        <select aria-label="Chọn đoạn sóng" value={tick} onChange={e => setTick(Number(e.target.value))}>
          {quality.map((ok, i) => <option key={i} value={i}>
            {time(i * 5)} – {time(i * 5 + 5)}{marks.some(t => Math.ceil(t / 5) === i + 1) ? ' · AI' : ok ? '' : ' · Kém'}
          </option>)}
        </select>
        <button type="button" aria-label="Tiến 5 giây" disabled={tick === quality.length - 1} onClick={() => setTick(tick + 1)}><ChevronRight size={18} /></button>
      </div>
      <div className="rr-chart" role="img" aria-label="Tám kênh EEG trong 5 giây đã chọn">
        <div>{strip.names.map(name => <span key={name}>{name}</span>)}</div>
        <svg viewBox="0 0 1250 384" preserveAspectRatio="none" aria-hidden="true">
          {[250,500,750,1000].map(x => <path key={x} d={'M' + x + ',0v384'} stroke="#dbe4e1" vectorEffect="non-scaling-stroke" />)}
          {strip.paths.map((d,i) => <path key={i} d={d} fill="none" stroke="#125e54" strokeWidth="0.85" vectorEffect="non-scaling-stroke" />)}
        </svg>
      </div>
      <p>Trích từ CSV trên máy. Mỗi ô ngang 1 giây. Thang chung ±{strip.range} µV quanh trung bình từng kênh, tự điều chỉnh theo đoạn.</p>
    </div>
  );
}
