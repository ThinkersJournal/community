# SPDX-License-Identifier: MIT OR Apache-2.0
# Rebuilds the pass-1 measurement image (write-up 2026-10-08-imagemagick-pdq-spike.md, section 1); the original image no longer exists.
# Build from the scripts/ directory: docker build -t tj18c-pdq:1 -f pass4/Dockerfile .
FROM debian@sha256:a29215f6a35e51e22adffa17f89e9d2ef06214e64a2bad10d765c46aea49f11f
# The current Debian mirror no longer carries the pass-1 package versions, so apt reads the snapshot archive of 2026-10-08.
RUN S=http://snapshot.debian.org/archive && T=20261008T070000Z \
 && printf 'Types: deb\nURIs: %s\nSuites: %s\nComponents: main\nSigned-By: /usr/share/keyrings/debian-archive-keyring.gpg\n\n' \
      "$S/debian/$T" "trixie trixie-updates" "$S/debian-security/$T" trixie-security > /etc/apt/sources.list.d/debian.sources \
 && apt-get -o Acquire::Check-Valid-Until=false update && apt-get install -y --no-install-recommends \
      imagemagick=8:7.1.1.43+dfsg1-1+deb13u12 g++ git ca-certificates python3
RUN git init -q /te && cd /te && git remote add origin https://github.com/facebook/ThreatExchange.git \
 && git sparse-checkout set pdq && git fetch -q --depth 1 --filter=blob:none origin 85978d7cabdf631c0e4be9cb2be2816b2b9a6911 \
 && git checkout -q FETCH_HEAD && git rev-parse HEAD
COPY pass1/pdqtool.cpp /build/pdqtool.cpp
RUN cd /te && CIMG=$(dirname "$(find /te -name CImg.h | head -n 1)") && echo "CImg at $CIMG" && grep -m1 "define cimg_version" "$CIMG/CImg.h" \
 && g++ -O3 -std=c++14 -Dcimg_display=0 -I/te -I"$CIMG" /build/pdqtool.cpp pdq/cpp/common/*.cpp pdq/cpp/downscaling/*.cpp pdq/cpp/hashing/pdqhashing.cpp pdq/cpp/hashing/torben.cpp pdq/cpp/io/pdqio.cpp pdq/cpp/io/hashio.cpp -lpthread -o /usr/local/bin/pdqtool
