import { FieldworkApp } from "@/components/FieldworkApp";

export default async function HomePage({
  searchParams,
}: {
  searchParams: Promise<{ group?: string }>;
}) {
  const params = await searchParams;
  const initialGroupId = typeof params.group === "string" ? params.group : null;

  return <FieldworkApp initialGroupId={initialGroupId} />;
}
