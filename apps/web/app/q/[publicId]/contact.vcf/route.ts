import { publicContactDownload } from '../../../../lib/public-download';
export const dynamic = 'force-dynamic';
export async function GET(
  request: Request,
  { params }: { params: Promise<{ publicId: string }> },
) {
  return publicContactDownload(
    'cards',
    (await params).publicId,
    request.method,
  );
}

export const HEAD = GET;
