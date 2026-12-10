# Beets on the box, with Stereo (2026-12-10)

beets-flask (a web page around beets, with import jobs) replaces the plain `linuxserver/beets` project. Downloads
saves each finished record into its own folder in `~/music/Inbox`; beets-flask tags it, copies it into the library
(`~/music/Artist/Album`) with its cover, or leaves it for you to pick a match. Stereo reads beets' library file to learn
where each download went and what it matched (the Beets page, and each row on Downloads). beets copies rather than
moves, so an import can be undone in beets-flask; Stereo clears the inbox copy a week after beets files it.

## 1. Folders (terminal on the box)

```
mkdir -p ~/beets-flask/beets ~/beets-flask/beets-flask ~/music/Inbox
```

The old `~/beets` folder stays as it is (a backup); beets-flask starts its own library in `~/beets-flask/beets`.

## 2. beets' settings: `~/beets-flask/beets/config.yaml`

```yaml
directory: /var/home/admin/music
library: /config/beets/library.db
plugins: [musicbrainz, fetchart, embedart]   # a list (beets-flask 2.0 checks); musicbrainz must be named: in newer beets the lookup is a plugin
import:
  copy: yes
  move: no
  write: yes
  duplicate_action: skip
paths:
  default: $albumartist/$album%aunique{}/$track $title
  singleton: $artist/Singles/$artist - $title
  comp: Compilations/$album%aunique{}/$track $title
fetchart:
  auto: yes
embedart:
  auto: yes
```

The inbox must not have a name starting with a dot: beets-flask 2.0 fails on it (`KeyError: '/var/home/admin/music/.inbox'`,
seen on the box 2026-12-10). The `.ndignore` file inside keeps Navidrome out of it.

## 3. beets-flask's settings: `~/beets-flask/beets-flask/config.yaml`

```yaml
gui:
  inbox:
    folders:
      Stereo:
        name: "Stereo downloads"
        path: "/var/home/admin/music/Inbox"
        autotag: "auto"
```

`auto` files good matches by itself; the rest wait in beets-flask for you to pick one (or use `preview` to check every
one yourself).

## 4. The beets project in Arcane (replaces the linuxserver one)

The music folder is mounted at the same path inside as on the box (beets-flask asks for that), and `keep-id` makes files
it writes yours, like the old project. `user: 0:0` matters: beets-flask's start-up script must begin as root inside to
set up its `beetle` user (UID 1000, which keep-id makes you on the box); without it the container restarts over and
over with `su: Authentication failure` and `groupmod: Permission denied` (seen on the box, 2026-12-10).

```json
{"services":{"beets-flask":{"image":"docker.io/metasauce/beets-flask:stable","container_name":"beets-flask","restart":"unless-stopped","user":"0:0","ports":["5001:5001"],"userns_mode":"keep-id:uid=1000,gid=1000","security_opt":["label=disable"],"environment":{"TZ":"America/Toronto","USER_ID":"1000","GROUP_ID":"1000"},"volumes":["/var/home/admin/beets-flask:/config","/var/home/admin/music:/var/home/admin/music"]}}}
```

Open the port for your browser: `sudo firewall-cmd --permanent --add-port=5001/tcp && sudo firewall-cmd --reload`.
beets-flask is then at http://192.168.4.25:5001.

## 5. Stereo's project: four settings and one read-only folder

Add to `environment`:

```
"BEETS_INBOX":"/music/Inbox","BEETS_DB":"/beets/library.db","BEETS_HOST_MUSIC":"/var/home/admin/music","BEETS_URL":"http://192.168.4.25:5001"
```

and to `volumes`: `"/var/home/admin/beets-flask/beets:/beets:ro"`.

- `BEETS_INBOX`: the inbox as Stereo sees it (inside its music folder, `/music`)
- `BEETS_DB`: beets' library file, read-only
- `BEETS_HOST_MUSIC`: the music folder as beets sees it, so Stereo can turn beets' paths into its own
- `BEETS_URL`: where your browser finds beets-flask, for "Pick a match"
- `BEETS_KEEP_DAYS` (optional, 7): how long the inbox copy of a filed record is kept for undo

Songs go straight into your music unless "Send songs to beets too" is on (Downloads → Sources and settings): beets works
best with whole records. Better copies replace a file where it is and don't go through beets.
