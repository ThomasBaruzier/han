const DIGITS = ["영", "일", "이", "삼", "사", "오", "육", "칠", "팔", "구"];
const PLACES = ["", "십", "백", "천"];
const ONES = ["", "하나", "둘", "셋", "넷", "다섯", "여섯", "일곱", "여덟", "아홉"];
const SHORT = ["", "한", "두", "세", "네"];
const TENS = [
  "", "열", "스물", "서른", "마흔", "쉰", "예순", "일흔", "여든", "아흔"
];

function range(value, min, max, label) {
  if (!Number.isInteger(value) || value < min || value > max) {
    throw new RangeError(`${label} must be an integer from ${min} to ${max}.`);
  }
}

function belowMan(value) {
  let result = "";

  for (let place = 3; place >= 0; place -= 1) {
    const digit = Math.floor(value / 10 ** place) % 10;
    if (!digit) {
      continue;
    }
    if (digit !== 1 || place === 0) {
      result += DIGITS[digit];
    }
    result += PLACES[place];
  }

  return result;
}

export function sino(value) {
  range(value, 0, 99_999_999, "Sino-Korean number");

  if (value === 0) {
    return DIGITS[0];
  }

  const high = Math.floor(value / 10_000);
  const low = belowMan(value % 10_000);

  if (!high) {
    return low;
  }

  const prefix = high === 1 ? "만" : `${belowMan(high)}만`;
  return low ? `${prefix} ${low}` : prefix;
}

export function native(value, counted = false) {
  range(value, 1, 99, "Native Korean number");

  if (counted && value === 20) {
    return "스무";
  }

  const unit = value % 10;
  const ending = counted && unit < SHORT.length ? SHORT[unit] : ONES[unit];
  return TENS[Math.floor(value / 10)] + ending;
}

export function digitalTime(hour, minute) {
  range(hour, 0, 23, "Hour");
  range(minute, 0, 59, "Minute");
  return `${String(hour).padStart(2, "0")}:${String(minute).padStart(2, "0")}`;
}

export function clockTime(hour, minute, period = false) {
  range(hour, 0, 23, "Hour");
  range(minute, 0, 59, "Minute");

  const prefix = period ? (hour < 12 ? "오전 " : "오후 ") : "";
  const hours = `${native(hour % 12 || 12, true)} 시`;
  const minutes = minute === 30 ? " 반" : minute ? ` ${sino(minute)} 분` : "";

  return prefix + hours + minutes;
}

export function won(value) {
  return `${sino(value)} 원`;
}

export function digits(value) {
  range(value, 0, 99_999_999, "Price");
  return String(value).replace(/\B(?=(\d{3})+(?!\d))/g, ",");
}
