import {translate} from "./locales.js?v=0.1.55";
let language="de";
export function setLanguage(value){
  const code=String(value||"de").toLowerCase().split(/[-_]/)[0];
  const next=["de","fr","it","es","nl"].includes(code)?code:"en";
  if(next===language)return false;
  language=next;return true;
}
export const tr=(de,en)=>language==="de"?de:translate(en,language);
export const locale=()=>language==="en"?"en-GB":language;

const diagnostics = {
  "Matter-Gerät nicht verfügbar": "Matter device unavailable",
  "Alle aktivierten HA-Entitäten melden unavailable.": "All enabled HA entities report unavailable.",
  "Matter-Gerät teilweise verfügbar": "Matter device partially available",
  "Mindestens eine HA-Entität ist unavailable.": "At least one HA entity is unavailable.",
  "Kein Border Router per mDNS sichtbar": "No border router visible via mDNS",
  "Bei Matter über WLAN normal; andere Netze/VLANs oder mDNS-Filter sind möglich.": "Normal for Matter over Wi-Fi; other networks, VLANs or mDNS filters are possible.",
  "Border Router nicht mehr sichtbar": "Border router no longer visible",
  "Zuvor gesehen, jetzt nicht mehr per mDNS entdeckt; kein Nachweis eines Ausfalls.": "Previously discovered, now absent from mDNS; this does not prove an outage.",
  "mDNS-Diagnose nicht verfügbar": "mDNS diagnostics unavailable",
  "Discovery konnte nicht gestartet werden.": "Discovery could not be started.",
  "Mögliche Funkkanal-Überlappung": "Possible radio channel overlap",
  "Aus manuell eingetragenen Kanälen berechnet (20 MHz WLAN angenommen).": "Calculated from manually configured channels (assumes 20 MHz Wi-Fi).",
  "Nicht verfügbar kurz nach HA-Befehl": "Unavailable shortly after HA command",
  "Zeitlicher Zusammenhang, kein Nachweis der Ursache.": "Temporal correlation, not evidence of causation.",
  "Auf die Auswechselbank": "Moved to reserve",
  "Wieder im Einsatz": "Monitoring resumed",
  "Nicht mehr per mDNS sichtbar": "No longer visible via mDNS",
  "Wieder per mDNS sichtbar": "Visible via mDNS again",
  "Wieder erreichbar – automatisch eingewechselt": "Reachable again – automatically reactivated",
  "Widersprüchliche Routingdaten": "Conflicting routing data",
  "Direktlink gemeldet, Routenwahl offen": "Direct link reported, route selection unknown",
  "Router ohne Diagnosedaten": "Router has no diagnostic data",
  "Kein Routeneintrag zum Ziel": "No route entry to destination",
  "Kein gültiger Next Hop": "No valid next hop"
};
export function diagnosticText(value){
  if(language==="de"||typeof value!=="string")return value;
  if(value==="Mindestens 3 Leader-Wechsel in einer Stunde")return "At least 3 Leader changes in one hour";
  if(Object.hasOwn(diagnostics,value))return diagnostics[value];
  // Findings are stored as a title/detail pair and the command event has a fixed suffix.
  const parts=value.split(/ [–-] /);
  if(parts.length===2&&Object.hasOwn(diagnostics,parts[0])&&Object.hasOwn(diagnostics,parts[1]))
    return diagnostics[parts[0]]+" – "+diagnostics[parts[1]];
  return value.replace(/ innerhalb von 120 s$/, " within 120 s");
}
