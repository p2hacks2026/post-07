import { JoinGroupClient } from "@/components/JoinGroupClient";

export default async function JoinGroupPage({
  params,
}: {
  params: Promise<{ code: string }>;
}) {
  const { code } = await params;

  return <JoinGroupClient rawCode={decodeURIComponent(code)} />;
}
