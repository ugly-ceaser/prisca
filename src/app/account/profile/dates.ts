/** For example "20 January 2027", in the reader's own time zone. */
export const longDate = (date: Date | string) =>
  new Date(date).toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric" });
