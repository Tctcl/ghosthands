// German words for features.ts. Status and test devices stay in features.ts, so both languages always claim the same.
// Keys are the English names. A missing one stops the build.
import type { Device, Feature, Status } from './features';

export const statusLabelDe: Record<Status, string> = {
  tested: 'Getestet',
  built: 'Gebaut, noch nicht auf echten Geräten getestet',
  planned: 'Geplant',
};

export const areasDe: Record<Feature['area'], string> = {
  'Use it': 'Bedienen',
  Agents: 'Agenten',
  'Browsers and PC': 'Browser und PC',
  'Automate it': 'Automatisieren',
  'Camera and sound': 'Kamera und Ton',
  Games: 'Spiele',
  'Fix it': 'Reparieren',
  'Get it': 'Installieren',
};

/** English short name: [short name, full name] */
export const featuresDe: Record<string, [string, string]> = {
  'Live screen and touch': ['Live-Bildschirm und Touch', 'Live-Bildschirm, Tippen, Scrollen und Schreiben'],
  'File browser': ['Dateien', 'Dateien zwischen PC und Handy hin und her ziehen'],
  'Extra screens': ['Zusätzliche Bildschirme', 'Zusätzliche virtuelle Bildschirme'],
  Clipboard: ['Zwischenablage', 'Zwischenablage zwischen PC und Handy'],
  'Panel canvas': ['Freie Arbeitsfläche', 'Arbeitsfläche mit Panels, eigenen Fenstern, gespeicherten Layouts und Befehlsleiste'],
  'QR pairing': ['Koppeln per QR-Code', 'WLAN-Kopplung per QR-Code, mit einem Klick von USB auf WLAN wechseln'],
  'Finds your phone again': ['Findet dein Handy wieder', 'Gemerkte WLAN-Handys werden wiedergefunden, auch wenn sich ihre Adresse ändert'],
  'Unlock from the PC': ['Entsperren vom PC aus', 'Entsperren per Knopf, mit verschlüsselt gespeicherter PIN'],
  'Many phones at once': ['Viele Handys zugleich', 'Mehrere Handys nebeneinander, mit einem Makro oder deiner Eingabe auf allen angehakten'],
  'Your own shortcuts': ['Eigene Tastenkürzel', 'Tastenkürzel ändern oder eigene anlegen, für Makros, Texte und Bitten an den Agenten'],
  'Wakes the screen': ['Weckt den Bildschirm', 'Sagt, wenn der Handy-Bildschirm aus ist, und holt das Bild zurück'],
  'Read-only mode': ['Nur ansehen', 'Nur ansehen: Agenten und Skripte dürfen schauen, aber nichts antippen'],
  'Agents ask first': ['Agenten fragen zuerst', 'Verbindung von Agenten über MCP, mit Rechte-Abfrage'],
  'Agent cursors': ['Agenten-Cursor', 'Ein Cursor für jeden Agenten und eine Liste mit allem, was er getan hat'],
  'Many steps at once': ['Viele Schritte auf einmal', 'Agenten schicken bis zu 20 Berührungen, Texte und Tasten in einem Aufruf ans Handy'],
  'Take over any time': ['Jederzeit übernehmen', 'Übernimm mitten in einer Aufgabe, und der Agent hört auf'],
  'Pause all agents': ['Alle Agenten pausieren', 'Ein Tastenkürzel, das alle Agenten pausiert, und ein Aktionsprotokoll'],
  'Agents use a browser': ['Agenten im Browser', 'Agenten nutzen einen Browser, den Ghosthands startet: öffnen, lesen, klicken, tippen und Formulare ausfüllen'],
  'Your own tabs': ['Deine eigenen Tabs', 'Gib einem Agenten einen Tab aus deinem Firefox, Chrome oder Edge, mit deinen Anmeldungen'],
  'Compares products': ['Vergleicht Produkte', 'Agenten lesen bis zu zehn Seiten auf einmal und vergleichen Tests und Preise, mit Quellen'],
  'Agents use programs': ['Agenten in Programmen', 'Agenten bedienen Programme auf deinem PC mit Maus und Tastatur, unter Windows'],
  'Macros from an agent': ['Makros vom Agenten', 'Speichere als Makro, was ein Agent gerade getan hat, und spiel es ohne KI ab'],
  'Scheduled macros': ['Makros nach Zeitplan', 'Makros nach Zeitplan auf Handys und in Browsern'],
  'Pro camera': ['Profi-Kamera', 'Jedes Objektiv hinten, ISO, Belichtungszeit, Fokus und Weißabgleich von Hand, RAW-Fotos und Video in 4K mit 60 Bildern pro Sekunde'],
  'Agents ask you': ['Agenten fragen dich', 'Agenten stellen dir eine Frage und warten auf die Antwort'],
  'See what it saw': ['Sehen, was er sah', 'Das Bild hinter jedem Schritt eines Agenten'],
  'Control each agent': ['Jeden Agenten steuern', 'Einen Agenten pausieren, auf bestimmte Handys beschränken oder trennen'],
  'Agents read notifications': ['Agenten lesen Mitteilungen', 'Agenten lesen Benachrichtigungen und warten auf neue'],
  'Agents copy files': ['Agenten kopieren Dateien', 'Agenten listen, lesen und kopieren Dateien auf dem Handy'],
  'Agents wait': ['Agenten warten ab', 'Agenten warten, bis sich der Bildschirm ändert oder zur Ruhe kommt'],
  'Runs in the tray': ['Läuft im Hintergrund', 'Arbeitet neben der Uhr weiter, mit einem kleinen Live-Fenster, das alles zeigt und dich fragt'],
  'Agents in the app': ['Agenten in der App', 'Mit OpenCode, Claude Code, Gemini oder Codex in einer Seitenleiste chatten'],
  'Agents see and hear': ['Agenten sehen und hören', 'Agenten machen Kamerabilder und nehmen bis zu 30 Sekunden Ton auf'],
  Macros: ['Makros', 'Makros auf Handys, in Browsern und in Programmen: aufnehmen, bearbeiten und abspielen'],
  'Script API': ['Script-API', 'Script-API, SDKs für TypeScript und Python, Testläufer'],
  'Both cameras at once': ['Beide Kameras zugleich', 'Front- und Rückkamera gleichzeitig live'],
  'Webcam in OBS': ['Webcam in OBS', 'Handy-Kamera als Webcam in OBS unter Windows 11, eine Kamera zur Zeit'],
  'Webcam elsewhere': ['Webcam woanders', 'Handy-Kamera als Webcam in anderen Programmen und unter Windows 10'],
  'Virtual mic': ['Virtuelles Mikrofon', 'Handy-Mikrofon als Mikrofon am PC'],
  'Phone as speaker': ['Handy als Lautsprecher', 'PC-Ton auf dem Handy oder auf einem damit gekoppelten Headset'],
  'Audio patch panel': ['Ton-Steckfeld', 'Steckfeld für Handy- und PC-Ton, mit Pegel und Stummschaltung'],
  'OBS sources': ['Quellen für OBS', 'Jeder Handy-Bildschirm und jede Kamera als eigene Quelle in OBS, nur Bild'],
  'Combined camera': ['Kombinierte Kamera', 'Mehrere Bildschirme und Kameras in einem Bild, für OBS oder als Webcam'],
  'Keys and gamepad': ['Tasten und Gamepad', 'Tasten, Maus und Gamepad steuern Berührungen in Spielen'],
  'Agents that play': ['Agenten, die spielen', 'Agenten nutzen deine Spielsteuerung mit Namen, auch als Makroschritt'],
  'Dead-screen rescue': ['Hilfe bei totem Display', 'Rettung: sieben geführte Schritte, üben am Emulator und Dateien herunterkopieren'],
  'Device doctor': ['Geräte-Check', 'Geräte-Check: findet Probleme bei Verbindung und Einrichtung und schlägt Lösungen vor'],
  'adb download': ['adb-Download', 'adb unter Windows mit einem Klick laden'],
  'Windows installer': ['Windows-Installer', 'Windows-Installer'],
  'Linux packages': ['Linux-Pakete', 'AppImage, deb und rpm für Linux (x64)'],
  'Package managers': ['Paketmanager', 'winget, Scoop und AUR'],
};

export const phoneWordsDe: Record<string, string> = {
  'USB and Wi-Fi': 'USB und WLAN',
  'Wi-Fi': 'WLAN',
  'Screen and input': 'Bildschirm und Eingabe',
  Files: 'Dateien',
  'Both cameras at once': 'Beide Kameras zugleich',
  'Extra screen': 'Zusätzlicher Bildschirm',
};

export const devicesDe: Record<Device['kind'], Pick<Device, 'name' | 'state' | 'text'>> = {
  phone: { name: 'Android-Handys', state: 'Läuft heute', text: 'Bildschirm sehen, tippen, schreiben, Dateien verschieben, zusätzliche Bildschirme öffnen und jede Kamera nutzen. Bisher auf zwei Handys getestet.' },
  browser: { name: 'Browser', state: 'Läuft, noch früh', text: 'Ein Agent bekommt einen eigenen Browser oder einen Tab von dir. Er fragt bei jeder Website zuerst. Du schaltest das in der App ein.' },
  computer: { name: 'Dein PC', state: 'Läuft, noch früh', text: 'Ein Agent bedient Programme mit Maus und Tastatur und lässt los, sobald du die Maus bewegst. Nur unter Windows, und du schaltest es in der App ein.' },
  handheld: { name: 'Handheld-Konsolen', state: 'Als Nächstes', text: 'Die nächste Geräteart, nach Android 1.0. Sie bekommt eine eigene Version, sobald sie auf echten Geräten getestet ist.' },
  console: { name: 'Heimkonsolen', state: 'Später', text: 'Noch nicht begonnen. Geplant ist, das Bild zu sehen und Controller-Eingaben vom PC zu senden.' },
  tv: { name: 'Fernseher und TV-Boxen', state: 'Später', text: 'Noch nicht begonnen. Eine Fernbedienung, auf der du tippen kannst, die Skripte versteht und die du einem Agenten geben kannst.' },
  headset: { name: 'VR-Brillen', state: 'Später', text: 'Noch nicht begonnen. Gedacht für flache Fenster und Einstellungen, nicht zum Spielen in VR.' },
  reader: { name: 'E-Reader', state: 'Später', text: 'Noch nicht begonnen. Ein kleiner Bildschirm, der sich gut für Skripte eignet.' },
};

/** Where something was tested, when it is more than a device's name. */
export const testedOnDe: Record<string, string> = {
  'Firefox on Windows 11': 'Firefox unter Windows 11',
  'Windows 11, in a browser': 'Windows 11, im Browser',
  'Windows 11, with a small test program': 'Windows 11, mit einem kleinen Testprogramm',
  'Pixel 7 Pro, with OpenCode': 'Pixel 7 Pro, mit OpenCode',
};
