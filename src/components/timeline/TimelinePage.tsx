import React from 'react';
import { Clock, Calendar, CheckCircle2, Stethoscope, Building2, User, FileText } from 'lucide-react';
import { Case, Message } from '../../types';

interface TimelinePageProps {
  activeCase: Case | null;
  messages: Message[];
}

export const TimelinePage: React.FC<TimelinePageProps> = ({ activeCase, messages }) => {
  if (!activeCase) {
    return (
      <div className="flex-1 flex items-center justify-center text-slate-400 text-xs p-8">
        No active case selected for timeline view.
      </div>
    );
  }

  return (
    <div className="flex-1 overflow-y-auto p-6 bg-slate-50 space-y-6">
      <div className="bg-white rounded-2xl p-6 border border-slate-200 shadow-xs">
        <div className="flex items-center gap-2">
          <Calendar className="w-5 h-5 text-teal-600" />
          <h1 className="text-xl font-bold text-slate-900">Longitudinal Medical Timeline</h1>
        </div>
        <p className="text-xs text-slate-500 mt-1">
          Chronological milestone trajectory for Case <span className="font-mono font-bold text-slate-800">{activeCase.caseCode}</span>: {activeCase.title}
        </p>
      </div>

      <div className="bg-white rounded-2xl p-6 border border-slate-200 shadow-xs">
        <div className="relative border-l-2 border-teal-200 ml-4 space-y-8 py-2">
          {messages.map((msg, idx) => (
            <div key={msg.id} className="relative pl-6">
              {/* Dot Icon */}
              <div className="absolute -left-[9px] top-1 w-4 h-4 rounded-full bg-white border-2 border-teal-600 flex items-center justify-center">
                <span className="w-1.5 h-1.5 rounded-full bg-teal-600"></span>
              </div>

              <div className="text-xs">
                <span className="font-mono text-[10px] text-teal-700 font-semibold block mb-0.5">
                  {new Date(msg.createdAt).toLocaleDateString('en-US', {
                    month: 'short',
                    day: 'numeric',
                    year: 'numeric',
                    hour: 'numeric',
                    minute: '2-digit',
                  })}
                </span>
                <div className="flex items-center gap-2">
                  <span className="font-bold text-slate-900">{msg.authorName}</span>
                  <span className="text-[10px] px-1.5 py-0.2 rounded bg-slate-100 text-slate-600 uppercase font-semibold">
                    {msg.authorRole}
                  </span>
                  <span className="text-[10px] px-1.5 py-0.2 rounded bg-teal-50 text-teal-700 font-medium">
                    {msg.entryType.replace('_', ' ')}
                  </span>
                </div>
                <p className="text-slate-600 mt-1 leading-relaxed bg-slate-50/60 p-3 rounded-xl border border-slate-100">
                  {msg.content}
                </p>
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
};
