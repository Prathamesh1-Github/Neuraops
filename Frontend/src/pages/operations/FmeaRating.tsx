import { useId } from 'react';
import { Textarea } from '@/components/ui/textarea';
import { Field, PlainSelect } from '@/components/form/fields';
import type { RatingDraft } from './fmeaTypes';


const SCALES = {
  severity: 'Severity of the effect (10 = hazardous / without warning)',
  occurrence: 'Likelihood the cause occurs (10 = almost certain)',
  detection: 'Chance the controls miss it (10 = cannot detect)',
} as const;
const OPTIONS = Array.from({ length: 10 }, (_, i) => ({ value: String(i + 1), label: String(i + 1) }));

/** Severity, occurrence and detection (1–10) and the reason for them. RPN is shown only after saving, from the server. */
export function RatingFields({ value, onChange }: { value: RatingDraft; onChange: (v: RatingDraft) => void }) {
  const uid = useId();
  return (
    <div className="space-y-3">
      <div className="grid gap-3 sm:grid-cols-3">
        {(Object.keys(SCALES) as Array<keyof typeof SCALES>).map((k) => (
          <Field key={k} label={k[0].toUpperCase() + k.slice(1)} hint={SCALES[k]}>
            <PlainSelect value={value[k] ? String(value[k]) : ''} onChange={(v) => onChange({ ...value, [k]: Number(v) })} options={OPTIONS} placeholder="1–10" />
          </Field>
        ))}
      </div>
      <Field label="Why these ratings" htmlFor={`${uid}-rationale`} hint="Kept with the assessment, e.g. what was seen, how often, which control catches it">
        <Textarea id={`${uid}-rationale`} value={value.rationale} onChange={(e) => onChange({ ...value, rationale: e.target.value })} rows={2} />
      </Field>
    </div>
  );
}
