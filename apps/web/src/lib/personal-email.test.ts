import { expect, test } from "vitest";
import { isPersonalEmail } from "./personal-email";

test("addresses at the big free providers are personal, in any case and with spaces", () => {
  for (const email of [
    "dana@gmail.com", "Dana@GMail.com ", " dana@googlemail.com", "dana@outlook.com", "dana@hotmail.com", "dana@live.com", "dana@msn.com",
    "dana@yahoo.com", "dana@yahoo.co.uk", "dana@yahoo.fr", "dana@icloud.com", "dana@me.com", "dana@mac.com", "dana@aol.com",
    "dana@proton.me", "dana@protonmail.com", "dana@pm.me", "dana@gmx.com", "dana@gmx.de", "dana@gmx.net", "dana@web.de", "dana@mail.com",
    "dana@yandex.com", "dana@yandex.ru", "dana@zoho.com", "dana@fastmail.com", "dana@hey.com", "dana@tutanota.com", "dana@qq.com", "dana@163.com",
  ]) expect(isPersonalEmail(email), email).toBe(true);
});

test("work addresses, look-alikes and nonsense are not personal", () => {
  for (const email of ["dana@kennel.co", "dana@gmail.com.example.com", "dana@notgmail.com", "dana@mail.gmail.com", "gmail.com", "", "dana@"]) {
    expect(isPersonalEmail(email), email).toBe(false);
  }
});
