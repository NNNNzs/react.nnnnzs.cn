import type { NextRequest } from 'next/server';
import { handleEditorRequest } from '@/lib/ai-editor';

export function POST(request: NextRequest) {
  return handleEditorRequest(request, 'description');
}
