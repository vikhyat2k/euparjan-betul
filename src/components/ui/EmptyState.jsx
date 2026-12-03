import React from 'react';
import { CloudOff, Upload } from 'lucide-react';

export function EmptyState({
  titleHindi = 'डेटा उपलब्ध नहीं',
  titleEnglish = 'No Data Available',
  messageHindi = 'डेटा देखने के लिए पहले अपलोड करें',
  messageEnglish = 'Upload data to see analytics',
  onUpload,
  uploadLabel = 'डेटा अपलोड करें',
}) {
  return (
    <div className="flex flex-col items-center justify-center py-16 text-center">
      <div className="w-16 h-16 rounded-full bg-gray-100 flex items-center justify-center mb-4">
        <CloudOff className="w-8 h-8 text-gray-400" />
      </div>
      <h3 className="text-base font-semibold text-gray-700 font-family-devanagari">
        {titleHindi}
      </h3>
      <p className="text-sm text-gray-500 mt-1">{titleEnglish}</p>
      <p className="text-xs text-gray-400 mt-1 font-family-devanagari">{messageHindi}</p>
      {onUpload && (
        <button
          onClick={onUpload}
          className="mt-4 flex items-center gap-2 px-4 py-2 bg-navy-900 text-white text-sm rounded-lg hover:bg-navy-800 transition-colors"
        >
          <Upload className="w-4 h-4" />
          {uploadLabel}
        </button>
      )}
    </div>
  );
}
