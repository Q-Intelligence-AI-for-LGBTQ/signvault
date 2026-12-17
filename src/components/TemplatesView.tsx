import { ArrowRight, FileText } from 'lucide-react';
import type { TemplateId } from '../types/signing';

interface TemplatesViewProps {
  onUseTemplate: (templateId: TemplateId) => void;
}

const TEMPLATES: {
  id: TemplateId;
  title: string;
  category: string;
  pages: string;
  description: string;
}[] = [
  {
    id: 'nda',
    title: 'Mutual Non-Disclosure Agreement',
    category: 'Confidentiality',
    pages: '1 Page PDF',
    description:
      'Bilateral confidentiality agreement covering proprietary materials, exclusions, 3-year survival term, and electronic execution.',
  },
  {
    id: 'consulting',
    title: 'Independent Consulting Agreement',
    category: 'Commercial Services',
    pages: '1 Page PDF',
    description:
      'Services engagement defining deliverables, 15-day net invoicing, intellectual property assignment, and contractor status.',
  },
  {
    id: 'offer',
    title: 'Executive Employment Offer Letter',
    category: 'People & HR',
    pages: '1 Page PDF',
    description:
      'Formal employment offer detailing reporting structure, compensation, equity vesting schedule, and confidentiality terms.',
  },
];

export function TemplatesView({ onUseTemplate }: TemplatesViewProps) {
  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-xl font-semibold text-slate-900">Agreement Templates</h1>
        <p className="text-sm text-slate-600 mt-1">
          Generate a clean, ready-to-sign PDF and customize draggable signature fields in seconds.
        </p>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
        {TEMPLATES.map((tpl) => (
          <div
            key={tpl.id}
            className="bg-white border border-slate-200 rounded-xl p-6 flex flex-col justify-between space-y-5"
          >
            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <div className="w-9 h-9 rounded-lg bg-blue-50 text-blue-700 flex items-center justify-center">
                  <FileText className="w-4 h-4" />
                </div>
                <span className="text-xs text-slate-500 font-mono tabular-nums">
                  {tpl.category} · {tpl.pages}
                </span>
              </div>
              <h2 className="text-base font-semibold text-slate-900">{tpl.title}</h2>
              <p className="text-xs text-slate-600 leading-relaxed">{tpl.description}</p>
            </div>

            <button
              type="button"
              onClick={() => onUseTemplate(tpl.id)}
              className="w-full inline-flex items-center justify-center gap-2 px-4 py-2 text-xs font-medium text-white bg-blue-700 hover:bg-blue-800 rounded-lg transition-colors whitespace-nowrap"
            >
              Use Template
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>
        ))}
      </div>
    </div>
  );
}
