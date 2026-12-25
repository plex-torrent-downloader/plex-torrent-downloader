# Plex Torrent Downloader

This is a Node.js application that enables downloading torrent files and adding them to a Plex/Jellyfin library. 



#### Unique Features

- Supports Plex/Jellyfin or ANY media server that can read from a directory
- **Jellyfin Integration** — automatically notifies Jellyfin servers when a download completes so new files are indexed immediately (supports multiple servers)
- Download Scheduler (Automatically Download new episodes)
- Transcoding features if ffmpeg is installed (with hardware acceleration support in beta)
- Built in search for torrents
- Slick UI (Tailwind) and mature codebase
- Download or stream downloaded content directly from the webui (as a backup)
- Search History, including query history
- Search History shows up in search, so you won't download the same thing twice
- Easy to secure webui with basic auth
- Easy to modify the app for typescript developers

#### Why Should I use this?

 - Prevent Malware by not having to navigate to torrent sites
 - Keep your NAS organized (if you use collections!)
 - Designed for binge-watchers

#### Torrent Search Services
 - 1377x.to
 - nyaa.si
 - The Pirate Bay

### Screenshots
[![Search Results](https://raw.githubusercontent.com/plex-torrent-downloader/plex-torrent-downloader/master/screenshots/search_results.png)](https://raw.githubusercontent.com/plex-torrent-downloader/plex-torrent-downloader/master/screenshots/search_results.png)


[See More Screenshots](https://github.com/plex-torrent-downloader/plex-torrent-downloader/blob/master/screenshots.md)

### Technical Documentation
[Technical Docs](https://github.com/plex-torrent-downloader/plex-torrent-downloader/blob/master/TECHNICAL.md)
### Installer Scripts

We currently have an installer script for ubuntu. You can install this on ubuntu by running this command

```
curl https://raw.githubusercontent.com/plex-torrent-downloader/installers/master/ubuntu-installer.sh | bash
```

### Requirements
 - Node.js (v18 or later)
 - npm or yarn

### Get Started 
- Install Node with NPM
- Clone this repository: `git clone git@github.com:plex-torrent-downloader/plex-torrent-downloader.git`
- CD Into directory `cd plex-torrent-downloader`
- Install NPM packages `npm i`
- Setup env file `cp .env.example .env`
- Build the Database `npx prisma migrate deploy`
- Generate Prisma Client `npx prisma generate`
- To run for development, `npm run build && npm run start` HMR is temporarily unavailable
- OR to build the app for production `npm run build`
- then run  `npm run start`
- Browse to `http://localhost:3000/setup` and configure the app settings

### Updating
If you installed from a git clone, you can update from **Settings → App Updates**. Pick a branch (default `master`) and click **Update & Restart**. The app pulls the latest code, runs `npm install --omit=dev`, `prisma generate`, `prisma migrate deploy` and `npm run build`, then exits.

The app does not restart itself after an update. Run it under systemd with `Restart=always` (or pm2) so it comes back up automatically. If an update fails partway through, the app keeps running the previous version and shows the log.

### Usage
Browse to http://localhost:3000.

Click on the "Add torrent" button and enter the magnet URL or the path to the torrent file.

Wait for the download to finish. The downloaded files should appear in the specified directory.

#### Jellyfin Integration

To have Jellyfin automatically index new downloads:

1. Go to **Settings → Jellyfin** and click **Add Jellyfin Server**
2. Enter your server's name, URL (e.g. `http://192.168.1.100:8096`), and an API key
3. Generate an API key in Jellyfin under **Dashboard → API Keys**
4. Use the **Test** button to verify the connection

Once configured, Jellyfin will be notified automatically whenever a torrent finishes downloading. Multiple servers are supported.

# Docker Setup

## Quick Start

1. **Update paths in `docker-compose.yml`**

   Edit the volume paths to match your media directories:
   ```yaml
   volumes:
     - "/path/to/your/movies:/mount"
   ```

2. **Run the application**
   ```bash
   docker-compose up -d
   ```

3. **Access the app**

   Open `http://localhost:3000`

## Configuration

- **Different port**: Change `"3000:3000"` to `"8080:3000"` in docker-compose.yml
- **View logs**: `docker-compose logs -f`
- **Stop**: `docker-compose down`

### License
This project is licensed under the terms of the MIT license. See the LICENSE file for details.
