// Click-to-annotate feedback (Agentation, MIT). Notes are kept in this browser
// by Agentation itself; "Send" also stores them in the project's shared data
// so Claude can read exactly which element each note is about.
import React from 'react';
import { createRoot } from 'react-dom/client';
import { Agentation } from 'agentation';

export function mountFeedback(el, { onSend, onCopy, toast }) {
  const root = createRoot(el);
  root.render(React.createElement(Agentation, {
    appName: 'Kabaddi workbench',
    useHashLocation: true,
    onSubmit: (md, notes) => { onSend && onSend(md, notes); },
    onCopy: (md) => { onCopy && onCopy(md); toast && toast('Notes copied: paste them in the thread'); },
  }));
}
