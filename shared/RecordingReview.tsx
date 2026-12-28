import { useEffect, useRef, useState } from 'react';
import { Activity, FileUp, Download, X } from 'lucide-react';
import { RecordingWindow } from './RecordingWindow';
import './recording-review.css';

type Review = {
  model: string;
  sampleCount: number;
  clock: 'SAMPLE' | 'TIME_S' | 'UNVERIFIED';
  quality: boolean[];
  reviewSeconds: number[];
  status: 'REVIEW' | 'INCOMPLETE' | 'NO_MARK';
};

type Props = {
  api: <T>(path: string, options: { method: 'POST'; body: FormData; signal: AbortSignal }) => Promise<T>;
};

const time = (s: number) => [Math.floor(s / 60), Math.floor(s % 60)]
  .map(v => String(v).padStart(2, '0')).join(':');

function Results({ result, file }: { result: Review; file: File }) {
  const [showWave, setShowWave] = useState(false);
  const { quality, reviewSeconds, sampleCount, status } = result;
  const good = quality.filter(Boolean).length * 5;
  const total = quality.length * 5;
  const tail = (sampleCount - total * 250) / 250;
  const title = status === 'REVIEW' ? 'Có đoạn cần xem lại'
    : status === 'INCOMPLETE' ? 'Tín hiệu chưa đủ để kết luận'
    : 'AI chưa đánh dấu đoạn nào';
  return (
    <div className="rr-results" role="status">
      <h3>{title}</h3>
      <p>{good} / {total} giây đạt kiểm tra chất lượng · {reviewSeconds.length} mốc cần xem</p>
      <div className="rr-track" aria-hidden="true">
        {quality.map((ok, i) => <span key={i} className={reviewSeconds.some(t => Math.ceil(t / 5) === i + 1)
          ? 'rr-mark' : ok ? 'rr-valid' : 'rr-gap'} />)}
      </div>
      <div className="rr-scale"><span>00:00</span><span>{time(total)}</span></div>
      <div className="rr-key">
        <span><i className="rr-valid" />Đạt chất lượng</span>
        <span><i className="rr-gap" />Tín hiệu kém</span>
        <span><i className="rr-mark" />Cần xem lại</span>
      </div>
      {reviewSeconds.length > 0 && <p><strong>AI đánh dấu lúc </strong>{reviewSeconds.map(time).join(' · ')}. Đây là thời điểm chấm điểm, có thể sau lúc tín hiệu thay đổi.</p>}
      {reviewSeconds.some(t => !quality[Math.ceil(t / 5) - 1]) &&
        <p className="rr-note">Có mốc AI nằm trong đoạn tín hiệu kém. Cần kiểm tra lại sóng gốc.</p>}
      {good < total && <p className="rr-note">Có {total - good} giây tín hiệu kém. Hãy kiểm tra tiếp xúc điện cực và đo lại nếu cần.</p>}
      {tail > 0 && <p>Còn {tail.toLocaleString('vi-VN')} giây cuối chưa đủ một đoạn 5 giây để chấm.</p>}
      {result.clock === 'UNVERIFIED' && <p>CSV thiếu mốc thời gian và số mẫu nên chưa kiểm tra được mất mẫu.</p>}
      <p>AI có thể bỏ sót bất thường. Kết quả này không xác nhận hay loại trừ bệnh.</p>
      <details onToggle={e => setShowWave(e.currentTarget.open)}>
        <summary>Xem sóng gốc 8 kênh</summary>
        {showWave && <RecordingWindow file={file} quality={quality} marks={reviewSeconds} time={time} />}
      </details>
      <a download="neurolink-review.json" href={'data:application/json;charset=utf-8,' + encodeURIComponent(JSON.stringify(result, null, 2))}>
        <Download size={16} aria-hidden /> Tải báo cáo JSON
      </a>
    </div>
  );
}

export function RecordingReview({ api }: Props) {
  const input = useRef<HTMLInputElement>(null);
  const task = useRef<AbortController | null>(null);
  const [file, setFile] = useState<File>();
  const [accepted, setAccepted] = useState(false);
  const [result, setResult] = useState<Review>();
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => () => task.current?.abort(), []);

  function choose(next?: File) {
    task.current?.abort();
    setBusy(false);
    setResult(undefined);
    setAccepted(false);
    const problem = next && (!next.size || next.size > 12 * 1024 * 1024 || !/\.csv$/i.test(next.name))
      ? 'Hãy chọn tệp CSV có dữ liệu, tối đa 12 MB.' : '';
    setError(problem);
    setFile(problem ? undefined : next);
  }

  async function submit() {
    if (!file || busy || !accepted) return;
    const controller = new AbortController();
    task.current = controller;
    const body = new FormData();
    body.append('recording', file, 'recording.csv');
    setBusy(true);
    setError('');
    setResult(undefined);
    const timer = setTimeout(() => {
      controller.abort();
      setBusy(false);
      setError('Máy chủ chưa trả kết quả sau 30 giây. Hãy thử lại.');
    }, 30000);
    controller.signal.addEventListener('abort', () => clearTimeout(timer), { once: true });
    try {
      const response = await api<Review>('/qeeg/review-recording', { method: 'POST', body, signal: controller.signal });
      if (response.model !== 'M62-B-full-f0') throw new Error('Máy chủ chưa dùng đúng M62-B. Hãy kiểm tra phiên bản.');
      if (!controller.signal.aborted) setResult(response);
    } catch (e) {
      if (!controller.signal.aborted) setError(e instanceof Error ? e.message : 'Chưa phân tích được tệp.');
    } finally {
      clearTimeout(timer);
      if (!controller.signal.aborted) setBusy(false);
    }
  }

  return (
    <section className="nl-review" aria-label="AI đọc EEG 8 kênh">
      <header><Activity size={20} aria-hidden /> M62-B <small>Nghiên cứu</small></header>
      <h2>Kiểm tra bản ghi EEG</h2>
      <p>Máy chủ dùng M62-B đầy đủ để tìm đoạn EEG cần xem lại. Cần kết nối mạng. Kết quả chỉ hỗ trợ nghiên cứu.</p>
      <div className="rr-picker">
        <input ref={input} type="file" hidden accept=".csv,text/csv" onChange={e => {
          choose(e.target.files?.[0]);
          e.target.value = '';
        }} />
        <button type="button" onClick={() => input.current?.click()}><FileUp size={18} aria-hidden />{file ? 'Đổi tệp' : 'Chọn tệp CSV'}</button>
        {file ? <><strong>{file.name}</strong><button type="button" aria-label="Bỏ tệp" onClick={() => choose()}><X size={18} /></button></>
          : <span>2–10 phút · 250 Hz · µV · Tối đa 12 MB</span>}
      </div>
      <details>
        <summary>Cách chuẩn bị CSV 8 kênh</summary>
        <p>Dòng đầu ghi tên điện cực theo đúng dây đo. Có thể đổi thứ tự cột. P7 và P8 cũng có thể ghi là T5 và T6.</p>
        <code>sample,Fp1,Fp2,F7,F8,P7,P8,O1,O2</code>
        <p>Mỗi dòng sau là một mẫu. Dùng dấu phẩy ngăn cột, dấu chấm thập phân. Có thể thêm cột sample (số mẫu liên tiếp) hoặc time_s (giây) trước 8 cột điện cực để kiểm tra mất mẫu.</p>
        <p>Không đổi AF7/AF8 thành F7/F8. Nếu chỉ có CH1–CH8, cần xác minh vị trí từng dây trước khi đặt tên.</p>
      </details>
      {file && !result && <>
        <label><input type="checkbox" checked={accepted} disabled={busy} onChange={e => setAccepted(e.target.checked)} />
          Tôi xác nhận đúng điện cực, 250 Hz, đơn vị µV và có quyền gửi bản ghi đã bỏ thông tin cá nhân tới máy chủ để phân tích.</label>
        <button className="rr-submit" type="button" disabled={!accepted || busy} onClick={submit}>
          {busy ? 'Đang phân tích…' : 'Phân tích bản ghi'}
        </button>
      </>}
      {error && <p className="rr-error" role="alert">{error}</p>}
      {result && file && <Results result={result} file={file} />}
      <footer>Chỉ gửi khi bạn chọn phân tích. Bản ghi và kết quả không tự lưu vào hồ sơ.</footer>
    </section>
  );
}
