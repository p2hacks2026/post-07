import { FieldworkApp } from "@/components/FieldworkApp";
import { getDailyTopic } from "@/lib/daily-topics";

export default async function HomePage({
  searchParams,
}: {
  searchParams: Promise<{ group?: string }>;
}) {
  const params = await searchParams;
  const initialGroupId = typeof params.group === "string" ? params.group : null;
  const initialDailyTopic = getDailyTopic();

  return (
    <FieldworkApp
      initialGroupId={initialGroupId}
      initialDailyTopic={initialDailyTopic}
    />
  );
}
