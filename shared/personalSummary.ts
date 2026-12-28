/** The personal vault stores metadata only. Predictions never become reference labels here. */
export function personalSummary(analysis: {
  durationSec?: number;
  samplingRateHz: number;
  channelsCount: number;
  montage: string;
  biomarkers: { meanDar: number; meanBsi: number; meanTar: number };
}, uploaded: boolean, note: string) {
  const { meanDar, meanBsi, meanTar } = analysis.biomarkers;
  const source = uploaded ? 'CSV cá nhân' : 'Dữ liệu minh họa';
  const summary = source + ' · DAR ' + meanDar + ' · BSI ' + meanBsi + ' · TAR ' + meanTar;
  return {
    title: 'Tóm tắt qEEG · ' + source,
    duration: analysis.durationSec ? analysis.durationSec + ' giây' : 'Chưa xác định',
    samplingRate: analysis.samplingRateHz + ' Hz',
    channelsCount: analysis.channelsCount,
    montage: analysis.montage,
    filter: 'Xem cấu hình trong báo cáo gốc',
    clinicalNote: [summary, note.trim()].filter(Boolean).join('\n'),
  };
}
