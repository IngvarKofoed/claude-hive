# iPhone notifications open Home

A tapped iPhone notification now opens Home, whatever it was about: a card's wait, the usage limit or a project chat's
question. The Mac's click still opens the card or the chat. The iPhone's test notification still opens Settings.

## Detail

- Revisits `2026-12-03-iphone-app-notifications`, whose spec had a tap open the card.
- Notifications already on the iPhone when this lands keep their old target.
- The choice is made on the backend (`PHONE_OPENS` in `toPhone`), so the worker stays generic and the test keeps
  `/settings` through the same `path` field.
- A chat's question and the usage limit land on a Home with no entry for them (the ● on the project's Chat, ☰'s usage
  line). This was accepted.
