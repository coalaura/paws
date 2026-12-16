package main

import (
	"context"
	"net/http"
	"sync"
	"time"

	"github.com/coalaura/openingrouter"
)

const (
	streamHeader = "X-Paws-Stream"
	streamGrace  = 15 * time.Second
)

type imageStream struct {
	key     string
	ctx     context.Context
	cancel  context.CancelFunc
	readers int
	expiry  *time.Timer
	changed chan struct{}
	latest  [3]*Chunk // Latest image, usage, then end or error. Never retain a frame history.
}

var (
	streamMx sync.Mutex
	streams  = make(map[string]*imageStream)
)

func (s *imageStream) generate(request *openingrouter.ImageGenerationRequest) {
	defer func() {
		failure := recover()
		if failure != nil {
			log.Warnf("image generation panic: %v", failure)

			s.publish(NewChunk(ChunkError, "image generation failed"))
		}
	}()

	dump("image.json", request)

	err := RunCompletion(s.ctx, s, request)
	if err != nil {
		s.publish(NewChunk(ChunkError, err))

		return
	}

	s.publish(NewChunk(ChunkEnd, nil))
}

func (s *imageStream) reject(err error) {
	streamMx.Lock()

	if streams[s.key] == s {
		delete(streams, s.key)
	}

	streamMx.Unlock()

	// Readers that joined during the upload already have a streaming response.
	s.publish(NewChunk(ChunkError, err))
}

func (s *imageStream) publish(chunk *Chunk) {
	streamMx.Lock()
	defer streamMx.Unlock()

	switch chunk.Type {
	case ChunkImage:
		s.latest[0] = chunk
	case ChunkUsage:
		s.latest[1] = chunk
	default:
		s.latest[2] = chunk
	}

	close(s.changed)
	s.changed = make(chan struct{})
}

func (s *imageStream) serve(w http.ResponseWriter, r *http.Request, request *openingrouter.ImageGenerationRequest) {
	response := NewStream(w, r.Context())

	err := response.WriteChunk(NewChunk(ChunkStart, nil))

	// Flush first, but keep a resumable generation alive if the POST reader left.
	if request != nil && (err == nil || s.key != "") && s.ctx.Err() == nil {
		go s.generate(request)
	}

	if err != nil {
		return
	}

	ticker := time.NewTicker(5 * time.Second)
	defer ticker.Stop()

	var sent [3]*Chunk

	for {
		streamMx.Lock()
		latest := s.latest
		changed := s.changed
		streamMx.Unlock()

		for index, chunk := range latest {
			if chunk == sent[index] {
				continue
			}

			err = response.WriteChunk(chunk)
			if err != nil || chunk.Type == ChunkEnd || chunk.Type == ChunkError {
				return
			}
		}

		sent = latest

		select {
		case <-r.Context().Done():
			return
		case <-s.ctx.Done():
			return
		case <-changed:
		case <-ticker.C:
			err = response.WriteChunk(NewChunk(ChunkAlive, nil))
			if err != nil {
				return
			}
		}
	}
}

func (s *imageStream) detach() {
	streamMx.Lock()
	defer streamMx.Unlock()

	s.readers--
	if s.readers != 0 || s.ctx.Err() != nil {
		return
	}

	if streams[s.key] != s {
		s.cancel()

		return
	}

	var timer *time.Timer

	timer = time.AfterFunc(streamGrace, func() {
		streamMx.Lock()
		defer streamMx.Unlock()

		if s.expiry == timer {
			delete(streams, s.key)
			s.cancel()
		}
	})

	s.expiry = timer
}

func startImageStream(key string) *imageStream {
	streamMx.Lock()
	defer streamMx.Unlock()

	if key != "" && (len(key) != 36 || streams[key] != nil) {
		return nil
	}

	ctx, cancel := context.WithCancel(context.Background())

	stream := &imageStream{
		key:     key,
		ctx:     ctx,
		cancel:  cancel,
		readers: 1,
		changed: make(chan struct{}),
	}

	if key != "" {
		streams[key] = stream
	}

	return stream
}

func lookupImageStream(key string) *imageStream {
	stream := streams[key]
	if stream != nil && stream.expiry != nil {
		stream.expiry.Stop()
		stream.expiry = nil
	}

	return stream
}

func HandleResumeImage(w http.ResponseWriter, r *http.Request) {
	streamMx.Lock()

	stream := lookupImageStream(r.Header.Get(streamHeader))
	if stream != nil {
		stream.readers++
	}

	streamMx.Unlock()

	if stream == nil {
		w.Header().Set("Cache-Control", "no-store")
		RespondJson(w, http.StatusGone, map[string]any{"error": "The generation is no longer available. Retry to start again."})

		return
	}

	defer stream.detach()

	stream.serve(w, r, nil)
}

func HandleCancelImage(w http.ResponseWriter, r *http.Request) {
	streamMx.Lock()

	stream := lookupImageStream(r.Header.Get(streamHeader))
	if stream != nil {
		delete(streams, stream.key)

		stream.cancel()
	}

	streamMx.Unlock()

	w.WriteHeader(http.StatusNoContent)
}
