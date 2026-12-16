package main

import (
	"context"
	"slices"
	"sort"
	"sync"
	"time"

	"github.com/coalaura/openingrouter"
)

type ModelOptions struct {
	CanStream     bool     `json:"can_stream"`
	AspectRatios  []string `json:"aspect_ratios"`
	Qualities     []string `json:"qualities"`
	Resolutions   []string `json:"resolutions"`
	MaxReferences int      `json:"max_references"`
	MinReferences int      `json:"min_references"`
}

type Model struct {
	ID      string        `json:"id"`
	Created int64         `json:"created"`
	Name    string        `json:"name"`
	ETAMs   int64         `json:"eta_ms,omitempty"`
	Pricing *ImagePricing `json:"pricing,omitempty"`
	Author  string        `json:"author,omitempty"`
	Options ModelOptions  `json:"options"`

	PriceEndpoints []ImagePriceEndpoint `json:"-"`
	PricingStale   bool                 `json:"-"`
	TextInputPrice float64              `json:"-"`
}

var (
	modelMx sync.RWMutex

	ModelMap  map[string]*Model
	ModelList []*Model
)

func (m *Model) resolveQuality(quality string) string {
	if quality != "" && quality != "auto" {
		return quality
	}

	// Use an explicit supported quality so generation and estimates agree.
	if len(m.Options.Qualities) > 0 && !slices.Contains(m.Options.Qualities, "auto") {
		return m.Options.Qualities[0]
	}

	return "auto"
}

func GetModel(name string) *Model {
	modelMx.RLock()
	defer modelMx.RUnlock()

	return ModelMap[name]
}

func StartModelUpdateLoop() error {
	err := LoadModels()
	if err != nil {
		return err
	}

	go func() {
		ticker := time.NewTicker(time.Duration(env.Settings.RefreshInterval) * time.Minute)

		for range ticker.C {
			err := LoadModels()
			if err != nil {
				log.Warnln(err)
			}
		}
	}()

	return nil
}

func LoadModels() error {
	log.Println("Refreshing model list...")

	base, err := OpenRouterListModels(context.Background())
	if err != nil {
		return err
	}

	list, err := openingrouter.ListFrontendModels(context.Background())
	if err != nil {
		return err
	}

	sort.Slice(list, func(i, j int) bool {
		return list[i].CreatedAt.After(list[j].CreatedAt.Time)
	})

	var (
		newList = make([]*Model, 0, len(list))
		newMap  = make(map[string]*Model, len(list))
	)

	for _, model := range list {
		if !slices.Contains(model.OutputModalities, "image") {
			continue
		}

		if model.Endpoint == nil {
			continue
		}

		var options ModelOptions

		if full, ok := base[model.Slug]; ok {
			options.CanStream = full.SupportsStreaming

			for paramName, parameter := range full.SupportedParameters {
				validEnum := parameter.Type == openingrouter.ImageCapabilityTypeEnum && len(parameter.Values) > 0

				switch paramName {
				case "aspect_ratio":
					if validEnum {
						options.AspectRatios = parameter.Values
					}
				case "quality":
					if validEnum {
						options.Qualities = parameter.Values
					}
				case "resolution":
					if validEnum {
						options.Resolutions = parameter.Values
					}
				case "input_references":
					if parameter.Type == openingrouter.ImageCapabilityTypeRange && parameter.Max != nil {
						options.MaxReferences = int(*parameter.Max)

						if parameter.Min != nil {
							options.MinReferences = int(*parameter.Min)
						}
					}
				}
			}
		}

		m := &Model{
			ID:      model.Slug,
			Created: model.CreatedAt.Unix(),
			Name:    model.ShortName,
			Author:  model.Author,
			Pricing: ImageModelPricing[model.Slug],
			Options: options,
		}

		if model.Endpoint.Pricing != nil {
			m.TextInputPrice = float64(model.Endpoint.Pricing.Prompt)
		}

		newList = append(newList, m)
		newMap[m.ID] = m
	}

	loadModelDetails(newList)

	log.Printf("Loaded %d models\n", len(newList))

	modelMx.Lock()

	ModelList = newList
	ModelMap = newMap

	modelMx.Unlock()

	return nil
}

func loadModelDetails(models []*Model) {
	client := OpenRouterClient()

	refreshContext, stopRefresh := context.WithTimeout(context.Background(), 30*time.Second)
	defer stopRefresh()

	queue := make(chan func(context.Context))

	var workers sync.WaitGroup

	for range 4 {
		workers.Go(func() {
			for load := range queue {
				ctx, cancel := context.WithTimeout(refreshContext, 10*time.Second)

				load(ctx)
				cancel()
			}
		})
	}

	for _, model := range models {
		queue <- func(ctx context.Context) {
			loadImagePricing(ctx, client, model)
		}
	}

	for _, model := range models {
		queue <- func(ctx context.Context) {
			endpoints, err := client.GetModelEndpoints(ctx, model.ID)
			if err != nil {
				log.Warnf("Generation timing for %s: %v\n", model.ID, err)

				return
			}

			model.ETAMs = imageGenerationETA(endpoints.Endpoints)
		}
	}

	close(queue)
	workers.Wait()
}

func imageGenerationETA(endpoints []openingrouter.ModelEndpoint) int64 {
	// OpenRouter provides percentiles, so weight typical latency by endpoint traffic.
	var (
		total  float64
		weight float64
	)

	for index := range endpoints {
		stats := endpoints[index].PerfLast30mByWorkload[openingrouter.WorkloadTypeImageGeneration]
		if stats.Latency == nil || stats.Latency.P50 <= 0 {
			continue
		}

		requests := 1

		if stats.RequestCount != nil {
			requests = *stats.RequestCount
		}

		if requests > 0 {
			total += stats.Latency.P50 * float64(requests)
			weight += float64(requests)
		}
	}

	if weight == 0 {
		return 0
	}

	return int64(total / weight)
}

func HasModelListChanged(list []openingrouter.FrontendModel) bool {
	modelMx.RLock()
	defer modelMx.RUnlock()

	if len(list) != len(ModelList) {
		return true
	}

	for i, model := range list {
		if ModelList[i].ID != model.Slug {
			return true
		}
	}

	return false
}
