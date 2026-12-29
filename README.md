# OilTemp4Hybrid for BMW iDrive 7

Shows an engine oil temperature gauge over the high-voltage battery gauge on the instrument cluster. For plug-in
hybrids with the digital cluster (1920 x 720).

**Early version, not yet confirmed in a car.** Try it while parked, and check that no warning light or other symbol is
hidden behind the picture. The position was measured on a standard (not M) cluster. Unofficial, and not made or
approved by BMW. Use at your own risk.

## Install

In the MGU Store:

1. Add the source `robertnisipeanu/idrive-apps` and install **Cluster renderer**.
2. Add this repository as a source, choose **Releases** and install **OilTemp4Hybrid**.
3. Open the app and choose in Settings when the gauge shows (it is off at first).

## Settings

- **Show the oil temperature:** always, when the engine is running, when the engine or gearbox is in Sport, alternating
  with the battery every 3 to 120 seconds, or never.
- **No oil temperature: show the pointer at the bottom:** on, the gauge stays when there is no temperature. Off, the
  battery gauge comes back.
- **Temperature unit:** as the car, °C or °F.
- **Scale:** where the blue, the middle and the red start and end. The pointer stays in the middle over the whole middle
  range (90 to 110 °C at first).
- **Move:** left, right, up or down by a few pixels.

Press the temperature on the app's page to try other values on the cluster. They go back after 3 seconds.

The temperature comes from a signal if the car sends one, else from the engine unit with a read-only diagnostic request
every 5 seconds. Nothing is written to the car, and nothing is read with the ignition off.

## Build

The app builds with [idrive7-apps](https://github.com/cauliflowermossgrape/idrive7-apps): copy `apps/oiltemp4hybrid`
into its `apps` folder and run `python kit/tools/build.py oiltemp4hybrid` there.

**Never publish that package as it is: it contains BMW's SDK.** Make the release files with:

    python tools/make_release.py <idrive7-apps>/dist/oiltemp4hybrid@<version>.tgz

## Licence

The code is MIT, with parts by others: see [NOTICE](NOTICE).
