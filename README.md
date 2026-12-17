# Just Type

A small Windows desktop speech-to-text notepad. Choose offline recognition with the bundled Vosk English (US) model or online recognition through the Web Speech API. Recognized speech is written directly into the text area; the app does not generate AI replies.

## Download

Download the Windows apps from the [latest GitHub Release](https://github.com/AlvaroEyza/Free-Speech-to-Text-local-app/releases/latest). Choose the **Setup** executable to install Just Type or the **portable** executable to run it without installation. Both include the speech model and do not require Node.js.

## Run from source

1. Install Node.js.
2. In this folder, run `npm install`.
3. Run `npm start`.

## Build Windows apps

Run `npm run dist`. The `dist` folder will contain a one-time app installer and a standalone portable `.exe`. Both include the app and speech model; neither needs Node.js or a separate Electron installation. The installed app opens faster because the portable file unpacks itself each time it runs.

The default Vosk mode runs locally and does not need an internet connection. Web Speech mode requires internet access and sends audio to the speech service provided by Electron/Chromium; availability depends on the Electron build. The app asks for microphone access the first time you dictate. The first offline recording can take a few seconds while the model loads.

## Background use

Launch Just Type once and it stays in the Windows notification area when you close its window. Press **Ctrl+P** from any application to show Just Type and start or stop dictation. Choose **Settings…** from the Just Type app menu or notification-area menu to select offline or Web Speech recognition and to change the shortcut. The mode is saved immediately; shortcut changes are saved with the **Save shortcut** button. The default shortcut is Ctrl+P.
