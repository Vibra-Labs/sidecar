# Telegram Quick Start

Connect your Telegram channel to Sidecar in 5 minutes.

## What You Need

- Telegram account
- Telegram mobile or desktop app
- 5 minutes

---

## Step 1: Create a Bot

1. Open Telegram and search for **@BotFather**
2. Send `/newbot` command
3. Choose a name (e.g., "My Content Bot")
4. Choose a username ending in `bot` (e.g., "my_content_bot")
5. Copy the **bot token** (looks like: `123456789:ABCdef...`)

⚠️ **Keep your token secret!**

---

## Step 2: Get Your Channel ID

**Option A: Web Telegram**
1. Go to [web.telegram.org](https://web.telegram.org)
2. Open your channel
3. Look at URL: `...#/im?p=c1234567890`
4. Your ID: `-1001234567890` (add `-100` prefix to the number)

**Option B: API Method**
1. Send a message in your channel
2. Visit: `https://api.telegram.org/bot<YOUR_TOKEN>/getUpdates`
3. Find `"chat":{"id":-1234567890}`
4. Copy the ID (including minus sign)

---

## Step 3: Add Bot to Channel

1. Open your Telegram channel
2. Go to **Administrators** → **Add Administrator**
3. Search for your bot username
4. Grant **Post messages** permission
5. Tap **Done**

---

## Step 4: Connect to Sidecar

1. In Sidecar, go to **Settings** → **Channels**
2. Click **Add channel** → **Telegram**
3. Paste your **Bot Token**
4. Enter your **Channel ID**
5. Click **Connect**
6. Send a test post: create a post, select the channel and choose **Post now**

✅ Check your Telegram channel for the test message!

---

## Post Your First Message

1. Go to **Create Post**
2. Write your message (up to 4,096 characters)
3. Add media (optional)
4. Select your Telegram channel
5. Choose time or **Post Now**

---

## Quick Tips

**Formatting:**
```
**Bold text**
*Italic text*
[Link text](https://example.com)
`Code`
```

**Limits:**
- 4,096 characters per message
- 10 MB for photos
- 50 MB for videos
- 20 posts per minute

**Media:**
- Upload 2-10 images for albums
- Supports JPG, PNG, MP4
- Captions limited to 1,024 characters

---

## Common Issues

**"Chat not found"**
- Check channel ID format: `-1001234567890`
- Ensure bot is added to channel

**"Bot was kicked"**
- Re-add bot as administrator
- Verify posting permissions

**"Invalid token"**
- Get new token from @BotFather: `/token`
- Copy complete token (no spaces)

---

## Need More Help?

- 📚 [Browse all help articles](/help)
- 💬 Email [support@example.com](mailto:support@example.com)
- ⚙️ Visit [Settings](/app/settings) to manage connections
