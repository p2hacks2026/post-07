import { useEffect, useState } from "react";
import {
  type ActiveTopicState,
  getCurrentTopicState,
} from "@/lib/daily-topics";

export function useDailyTopicState(
  initialTopicState?: ActiveTopicState,
): ActiveTopicState {
  const [topicState, setTopicState] = useState<ActiveTopicState>(
    () => initialTopicState ?? getCurrentTopicState(),
  );

  useEffect(() => {
    const refreshDailyTopic = () => {
      const next = getCurrentTopicState();
      setTopicState((prev) =>
        prev.topic === next.topic &&
        prev.label === next.label &&
        prev.specialSchedule?.id === next.specialSchedule?.id
          ? prev
          : next,
      );
    };

    const handleVisibilityChange = () => {
      if (document.visibilityState === "visible") {
        refreshDailyTopic();
      }
    };

    document.addEventListener("visibilitychange", handleVisibilityChange);
    const intervalId = window.setInterval(refreshDailyTopic, 60_000);

    return () => {
      document.removeEventListener("visibilitychange", handleVisibilityChange);
      window.clearInterval(intervalId);
    };
  }, []);

  return topicState;
}
