import { describe, expect, it } from 'vitest';
import { personalSummary } from '../../../../shared/personalSummary';

describe('personal EEG history', () => {
  const input = {
    montage: 'example', channelsCount: 8, samplingRateHz: 250, durationSec: 123,
    biomarkers: { meanDar: 1, meanBsi: 0.1, meanTar: 2 },
    classificationLabel: 'unverified', patientName: 'never-forward', waveform: [10, 20],
  };

  it('keeps only the summary and never promotes predictions to training data', () => {
    const data = personalSummary(input, true, '  note  ');
    expect(Object.keys(data).sort()).toEqual([
      'channelsCount', 'clinicalNote', 'duration', 'filter', 'montage', 'samplingRate', 'title',
    ]);
    expect(data.duration).toBe('123 giây');
    expect(data.clinicalNote).toContain('note');
    expect(JSON.stringify(data)).not.toMatch(/unverified|never-forward|TRAIN/);
  });

  it('identifies example data in the title and note', () => {
    const data = personalSummary(input, false, '');
    expect(data.title).toContain('minh họa');
    expect(data.clinicalNote).toContain('minh họa');
  });
});
