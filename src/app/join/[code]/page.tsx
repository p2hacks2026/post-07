import { JoinGroupClient } from "@/components/JoinGroupClient";

function safeDecodeURIComponent(value: string): string {
  try {
    return decodeURIComponent(value);
  } catch {
    return "";
  }
}

export default async function JoinGroupPage({
  params,
}: {
  params: Promise<{ code: string }>;
}) {
  const { code } = await params;

  return <JoinGroupClient rawCode={safeDecodeURIComponent(code)} />;
}
