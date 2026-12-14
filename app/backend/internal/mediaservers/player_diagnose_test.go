package mediaservers

import "testing"

func TestPlayerStreamWords(t *testing.T) {
	got := streamWords("/videos/x/master.m3u8?DeviceId=d&MediaSourceId=m&VideoCodec=h264,hevc&AudioCodec=aac&ApiKey=secret&PlaySessionId=p&hevc-rangetype=SDR&hevc-videobitdepth=8&api-key=no&TranscodeReasons=AudioCodecNotSupported")
	want := "AudioCodec=aac TranscodeReasons=AudioCodecNotSupported VideoCodec=h264,hevc hevc-rangetype=SDR hevc-videobitdepth=8"
	if got != want {
		t.Fatalf("got %q\nwant %q", got, want)
	}
}
