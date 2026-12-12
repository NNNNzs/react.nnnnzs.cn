import { NextResponse, type NextRequest } from 'next/server';
import { handleEditorRequest } from '@/lib/ai-editor';

export function POST(request: NextRequest) {
  return handleEditorRequest(request, 'ai_text');
}

/** 健康检查不调用模型。 */
export function GET() {
  return NextResponse.json({
    status: 'active',
    endpoint: '/api/ai/process',
    method: 'POST',
    supportedActions: ['refine', 'expand', 'summarize'],
    streamSupport: true,
    maxTextLength: 5000,
    note: '仅支持流式响应',
  });
}
