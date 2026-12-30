import dayjs from "dayjs";

export const TEHRAN_TIMEZONE = "Asia/Tehran";
export const TEHRAN_TZ_OFFSET_MINUTES = 210;

const tehranIsoDateFmt = new Intl.DateTimeFormat("en-CA", {
  timeZone: TEHRAN_TIMEZONE,
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});

export const getTehranIsoDate = (daysOffset = 0): string => {
  const target = new Date(Date.now() + daysOffset * 86400000);
  return tehranIsoDateFmt.format(target);
};

const hasTimezoneSuffix = (value: string): boolean =>
  /(?:Z|[+-]\d{2}:?\d{2})$/i.test(value.trim());

const jalaliDateFmt = new Intl.DateTimeFormat("fa-IR-u-ca-persian-nu-latn", {
  timeZone: TEHRAN_TIMEZONE,
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});

const jalaliDateTimeFmt = new Intl.DateTimeFormat("fa-IR-u-ca-persian-nu-latn", {
  timeZone: TEHRAN_TIMEZONE,
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  hour12: false,
});

const jalaliDateTimeSecFmt = new Intl.DateTimeFormat("fa-IR-u-ca-persian-nu-latn", {
  timeZone: TEHRAN_TIMEZONE,
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  second: "2-digit",
  hour12: false,
});

const jalaliShortFmt = new Intl.DateTimeFormat("fa-IR-u-ca-persian-nu-latn", {
  timeZone: TEHRAN_TIMEZONE,
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  hour12: false,
});

const tehranTimeFmt = new Intl.DateTimeFormat("fa-IR-u-ca-persian-nu-latn", {
  timeZone: TEHRAN_TIMEZONE,
  hour: "2-digit",
  minute: "2-digit",
  hour12: false,
});

const formatParts = (
  fmt: Intl.DateTimeFormat,
  date: Date,
  mode: "date" | "short" | "datetime" | "datetime-sec" | "time"
): string => {
  const parts = fmt.formatToParts(date);
  const map: Record<string, string> = {};
  for (const part of parts) {
    if (part.type !== "literal") map[part.type] = part.value;
  }
  const hour = map.hour === "24" ? "00" : map.hour;
  if (mode === "date") return `${map.year}/${map.month}/${map.day}`;
  if (mode === "time") return `${hour}:${map.minute}`;
  if (mode === "short") return `${map.month}/${map.day} ${hour}:${map.minute}`;
  if (mode === "datetime-sec") {
    return `${map.year}/${map.month}/${map.day} ${hour}:${map.minute}:${map.second}`;
  }
  return `${map.year}/${map.month}/${map.day} ${hour}:${map.minute}`;
};

// Parses a backend timestamp that may be UTC (no suffix) or already shifted to Tehran (+03:30)
const parseAsTehranInstant = (
  value: string,
  naiveIsUtc: boolean
): Date | null => {
  const raw = value.trim();
  if (!raw) return null;
  const iso = raw.includes("T") ? raw : raw.replace(" ", "T");
  const normalized = hasTimezoneSuffix(iso)
    ? iso
    : naiveIsUtc
    ? `${iso}Z`
    : `${iso}+03:30`;
  const d = new Date(normalized);
  return isNaN(d.getTime()) ? null : d;
};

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
  const d = parseAsTehranInstant(value, true);
  if (!d) return "-";
  return formatParts(jalaliDateTimeSecFmt, d, "datetime-sec");
};

export const formatUtcDate = (value: string | null | undefined): string => {
  if (!value) return "-";
  const d = parseAsTehranInstant(value, true);
  if (!d) return "-";
  return formatParts(jalaliDateFmt, d, "date");
};

export const formatUtcTime = (value: string | null | undefined): string => {
  if (!value) return "-";
  const d = parseAsTehranInstant(value, true);
  if (!d) return "-";
  return formatParts(tehranTimeFmt, d, "time");
};

export const formatUtcShortDateTime = (
  value: string | null | undefined
): string => {
  if (!value) return "-";
  const d = parseAsTehranInstant(value, true);
  if (!d) return "-";
  return formatParts(jalaliShortFmt, d, "short");
};

export const formatLocalDateTime = (value: string | null | undefined): string => {
  if (!value) return "-";
  const d = parseAsTehranInstant(value, false);
  if (!d) return "-";
  return formatParts(jalaliDateTimeFmt, d, "datetime");
};

export const formatTehranDate = (value: string | null | undefined): string => {
  if (!value) return "-";
  const raw = value.trim();
  // YYYY-MM-DD calendar day -> treat as midday Tehran to avoid boundary shift
  const d = /^\d{4}-\d{2}-\d{2}$/.test(raw)
    ? new Date(`${raw}T12:00:00+03:30`)
    : parseAsTehranInstant(raw, false);
  if (!d || isNaN(d.getTime())) return value;
  return formatParts(jalaliDateFmt, d, "date");
};

export const formatTehranShortDateTime = (
  value: string | null | undefined
): string => {
  if (!value) return "-";
  const d = parseAsTehranInstant(value, false);
  if (!d) return "-";
  return formatParts(jalaliShortFmt, d, "short");
};

export const formatTehranTime = (value: string | null | undefined): string => {
  if (!value) return "-";
  const d = parseAsTehranInstant(value, false);
  if (!d) return "-";
  return formatParts(tehranTimeFmt, d, "time");
};

export const formatUnixDate = (
  unixSeconds: number | null | undefined
): string => {
  if (!unixSeconds || unixSeconds <= 0) return "-";
  const d = new Date(unixSeconds * 1000);
  if (isNaN(d.getTime())) return "-";
  return formatParts(jalaliDateFmt, d, "date");
};

export const formatUnixDateTime = (
  unixSeconds: number | null | undefined
): string => {
  if (!unixSeconds || unixSeconds <= 0) return "-";
  const d = new Date(unixSeconds * 1000);
  if (isNaN(d.getTime())) return "-";
  return formatParts(jalaliDateTimeFmt, d, "datetime");
};
