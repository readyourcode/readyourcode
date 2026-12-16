import {
  createCipheriv,
  createDecipheriv,
  randomBytes,
  scryptSync,
} from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const directory = join(process.env.HOME, ".tauri");
const file = join(directory, "readyourcode-apple.enc");
const [password, ...fields] = readFileSync(0, "utf8").split("\n");
const derive = (salt) => scryptSync(password, salt, 32);
try {
  if (!password) throw Error();
  if (process.argv[2] === "save" && fields.length === 5) {
    mkdirSync(directory, { recursive: true, mode: 0o700 });
    const salt = randomBytes(16);
    const iv = randomBytes(12);
    const cipher = createCipheriv("aes-256-gcm", derive(salt), iv);
    const data = Buffer.concat([
      cipher.update(fields.join("\n")),
      cipher.final(),
    ]);
    writeFileSync(file, Buffer.concat([salt, iv, cipher.getAuthTag(), data]), {
      flag: "wx",
      mode: 0o600,
    });
  } else if (process.argv[2] === "load") {
    const data = readFileSync(file);
    const decipher = createDecipheriv(
      "aes-256-gcm",
      derive(data.subarray(0, 16)),
      data.subarray(16, 28),
    );
    decipher.setAuthTag(data.subarray(28, 44));
    process.stdout.write(
      Buffer.concat([decipher.update(data.subarray(44)), decipher.final()]),
    );
  } else throw Error();
} catch (error) {
  console.error(
    error.code === "EEXIST"
      ? "Saved credentials already exist. Use --load or delete the old file first."
      : "Cannot save or unlock Apple credentials. Check the file and export password.",
  );
  process.exitCode = 1;
}
