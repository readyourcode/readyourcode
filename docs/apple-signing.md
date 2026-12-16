# Set up Apple signing for macOS releases

The [desktop workflow](../.github/workflows/desktop.yml) reads six GitHub Actions repository secrets when it signs and notarizes a tagged macOS release. Local test builds and manual runs from a branch skip this step. Tagged releases also require the [desktop updater keys](releasing.md#signed-desktop-updates).

You need access to an Apple Developer Program team and permission to manage repository secrets. Keep the certificate export and passwords outside the repository. No project `.env` file is needed.

## Interactive setup

Once you have the credentials from steps 1 and 2, run one of these commands from the project root in zsh or bash. The script asks for each value, hides both passwords and encodes the .p12 file for you. Skip the clipboard command in step 2.

To export the six variables and save an encrypted copy in `~/.tauri/readyourcode-apple.enc`, run

```sh
source scripts/apple-env.sh
```

The script uses the .p12 export password to encrypt the other five values. Choose a strong export password and keep it separately. To reload all six variables, run `source scripts/apple-env.sh --load` and enter that password.

**Delete the saved file after use** with `rm -i ~/.tauri/readyourcode-apple.enc` and close the shell to clear the exports. This leaves the original .p12 file intact. The script refuses to overwrite a saved file.

To complete step 3 with GitHub CLI instead, sign in with `gh auth login` and replace `OWNER/REPO` with the target repository. This mode asks for confirmation before creating or replacing secrets and leaves your local environment unchanged.

```sh
source scripts/apple-env.sh --github OWNER/REPO
```

## 1. Find or create a signing identity

On your Mac, run the following command.

```sh
security find-identity -v -p codesigning
```

If you see a valid **Developer ID Application** identity for your team, skip to step 2. Otherwise, follow [Tauri's macOS signing guide](https://v2.tauri.app/distribute/sign/macos/) to create one.

1. In Keychain Access, choose **Keychain Access → Certificate Assistant → Request a Certificate From a Certificate Authority**. Enter your email and name, select **Saved to disk**, and save the certificate signing request (CSR).
2. Have the team's Account Holder open [Apple Developer Certificates](https://developer.apple.com/account/resources/certificates/list), click **+**, select **Developer ID Application**, and upload the CSR.
3. Download the issued certificate and double-click it on the Mac that generated the CSR. Run the command above again.

## 2. Gather the six values

- **APPLE_SIGNING_IDENTITY** — Copy the entire name between the quotation marks in the command output, such as `Developer ID Application: Your Name (ABC1234567)`. Omit the quotes and the leading hash.
- **APPLE_TEAM_ID** — Copy the Team ID from Membership details in your [Apple Developer account](https://developer.apple.com/account/). Check that it matches the ID in parentheses in the identity.
- **APPLE_ID** — Use the email address of the Apple Account you use for notarization on that team.
- **APPLE_PASSWORD** — At [account.apple.com](https://account.apple.com/), open **Sign-In and Security → App-Specific Passwords** and generate a password for this workflow. Use that password here. Keep your normal account password private. See [Apple's instructions](https://support.apple.com/en-us/102654).
- **APPLE_CERTIFICATE_PASSWORD** — In Keychain Access, open **My Certificates** and expand the matching certificate to confirm its private key is present. Select the certificate and choose **File → Export Items**. Save it as `certificate.p12` in Downloads. Use the password you choose to protect this export.
- **APPLE_CERTIFICATE** — Run the command below to copy the Base64-encoded export to your clipboard. Adjust the path if you saved it elsewhere. Treat the copied text as a private key.

```sh
base64 -i "$HOME/Downloads/certificate.p12" | pbcopy
```

## 3. Add the secrets to GitHub

1. In the GitHub repository, open **Settings → Secrets and variables → Actions → Secrets**.
2. Click **New repository secret**. Enter `APPLE_CERTIFICATE` as the name, paste the clipboard contents into **Secret**, and click **Add secret**.
3. Repeat for the five remaining names above. Enter each raw value without surrounding quotes or a variable assignment.
4. Confirm all six names appear under **Repository secrets**. Store the protected export securely and clear the clipboard with `pbcopy < /dev/null`.

## 4. Verify the next release

During the next [planned version release](releasing.md#prepare-a-version), open the macOS job in GitHub Actions and check that **Sign and notarize macOS release** passes. A manual branch run cannot validate these credentials. If the export fails to import, check that the file contains the private key and that `APPLE_CERTIFICATE_PASSWORD` matches the export password. Never print secret values in workflow logs.
