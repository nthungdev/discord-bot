import { downloadImage } from "./image-download";

const formatMemberIds = (memberIds: string[]): string =>
  memberIds.map((curr) => `<@${curr}>`).join(" ");

const message1 = (memberIds: string[]): string => {
  const members = formatMemberIds(memberIds);
  return `${members} bé ơi ngủ đi, đêm đã khuya rồi 🎶`;
};

const message2 = (memberIds: string[]): string => {
  const pronoun = memberIds.length > 1 ? " các " : " ";
  const members = formatMemberIds(memberIds);
  return `Đề nghị${pronoun}đồng chí ${members} cuốn gói lên giường ngủ`;
};

const message3 = (memberIds: string[]): string => {
  const members = formatMemberIds(memberIds);
  return `${members} có biết bây giờ là mấy giờ rồi không?`;
};

const message4 = (memberIds: string[]): string => {
  const members = formatMemberIds(memberIds);
  return `${members} it's bed time!`;
};

const message5 = (memberIds: string[]): string => {
  const members = formatMemberIds(memberIds);
  return `${members} lên giường với em đi mà!`;
};

export const getRandomSleepReminderMessage = (memberIds: string[]): string => {
  const messageEngines = [message1, message2, message3, message4, message5];
  const randomIndex = Math.floor(Math.random() * messageEngines.length);
  return messageEngines[randomIndex](memberIds);
};

/**
 * Downloads an image and encodes it as base64.
 *
 * @throws {ImageDownloadError} When the image exceeds the size limit, times out, or is unavailable.
 */
export const imageToBase64 = async (url: string): Promise<string> => {
  const image = await downloadImage(url);
  return image.toString("base64");
};
