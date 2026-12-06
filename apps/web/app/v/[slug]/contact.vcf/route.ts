import { publicContactDownload } from '../../../../lib/public-download';
export const dynamic = 'force-dynamic';
export async function GET(
  request: Request,
  { params }: { params: Promise<{ slug: string }> },
) {
  return publicContactDownload('aliases', (await params).slug, request.method);
}

export const HEAD = GET;
