import dayjs from "dayjs";

export const relativeExpiryDate = (expiryDate: number | null | undefined) => {
  let dateInfo = { status: "", time: "" };
  if (expiryDate) {
    if (
      dayjs(expiryDate * 1000)
        .utc()
        .isAfter(dayjs().utc())
    ) {
      dateInfo.status = "expires";
    } else {
      dateInfo.status = "expired";
    }
    const durationSlots: string[] = [];
    const duration = dayjs.duration(
      dayjs(expiryDate * 1000)
        .utc()
        .diff(dayjs())
    );
    if (duration.years() != 0) {
      durationSlots.push(
        Math.abs(duration.years()) +
          " year" +
          (Math.abs(duration.years()) != 1 ? "s" : "")
      );
    }
    if (duration.months() != 0) {
      durationSlots.push(
        Math.abs(duration.months()) +
          " month" +
          (Math.abs(duration.months()) != 1 ? "s" : "")
      );
    }
    if (duration.days() != 0) {
      durationSlots.push(
        Math.abs(duration.days()) +
          " day" +
          (Math.abs(duration.days()) != 1 ? "s" : "")
      );
    }
    if (durationSlots.length === 0) {
      if (duration.hours() != 0) {
        durationSlots.push(
          Math.abs(duration.hours()) +
            " hour" +
            (Math.abs(duration.hours()) != 1 ? "s" : "")
        );
      }
      if (duration.minutes() != 0) {
        durationSlots.push(
          Math.abs(duration.minutes()) +
            " min" +
            (Math.abs(duration.minutes()) != 1 ? "s" : "")
        );
      }
    }
    dateInfo.time = durationSlots.join(", ");
  }
  return dateInfo;
};

export const formatDuration = (
  seconds: number | null | undefined
): string => {
  if (seconds === null || seconds === undefined) return "-";
  const safeSeconds = Math.max(0, Math.floor(seconds));
  const days = Math.floor(safeSeconds / 86400);
  const hours = Math.floor((safeSeconds % 86400) / 3600);
  const minutes = Math.floor((safeSeconds % 3600) / 60);
  const secs = safeSeconds % 60;
  if (days > 0) {
    return `${days}d ${hours}h ${minutes}m`;
  }
  if (hours > 0) {
    return `${hours}h ${minutes}m`;
  }
  if (minutes > 0) {
    return `${minutes}m ${secs}s`;
  }
  return `${secs}s`;
};

export const formatUtcDateTime = (value: string | null | undefined): string => {
  if (!value) return "-";
  return dayjs.utc(value).local().format("YYYY-MM-DD HH:mm:ss");
};

export const formatLocalDateTime = (value: string | null | undefined): string => {
  if (!value) return "-";
  return dayjs(value).format("YYYY-MM-DD HH:mm");
};
