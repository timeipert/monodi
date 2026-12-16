import { BrowserModule } from '@angular/platform-browser';
import { NgModule, isDevMode, ErrorHandler, inject, provideAppInitializer } from '@angular/core';
import { GithubSessionService } from './github-session.service';
import { GlobalErrorHandler } from './global-error-handler';
import { ServiceWorkerModule } from '@angular/service-worker';
import { FormsModule } from '@angular/forms';
import { provideHttpClient, withInterceptorsFromDi } from '@angular/common/http';
import { Router, RouterModule } from '@angular/router';
import { CommonModule } from '@angular/common';
import { StatusLineService } from './status-line.service';
import { RangeSliderComponent } from './range-slider.component';
import { StatusLineComponent } from './status-line.component';
import { NgbModule } from '@ng-bootstrap/ng-bootstrap';
import { DragDropModule } from '@angular/cdk/drag-drop';
import { ScrollingModule } from '@angular/cdk/scrolling';

import { AppComponent } from './app.component';
// Removed LoginComponent
import { SettingsComponent } from './settings/settings.component';
import { SourcesOverviewComponent } from './sources-overview/sources-overview.component';
import { SourceComponent } from './source/source.component';
import { MarkdownEditorComponent } from './markdown-editor/markdown-editor.component';
import { DocumentComponent } from './document/document.component';
import { PdfExportDialogComponent } from './pdf-export-dialog.component';
import { SmartTableComponent } from './smart-table/smart-table.component';
import { ConfirmDeactivateGuard } from './ConfirmDeactivateGuard';
import { CommentComponent } from './comment/comment.component';
import { FlagPatternsDialogComponent } from './notes/flag-patterns-dialog.component';
import { MeiAnnotationDialogComponent } from './mei/mei-annotation-dialog.component';
import { MeiAttrPickerComponent } from './mei/mei-attr-picker.component';
import { MeiRulesPanelComponent } from './mei/mei-rules-panel.component';
import { MeiWrittenPanelComponent } from './mei/mei-written-panel.component';
import { MeiStartPanelComponent } from './mei/mei-start-panel.component';
import { MeiSchemaPanelComponent } from './mei/mei-schema-panel.component';
import { ComplexCommentComponent } from './complex-comment/complex-comment.component';
import { ParatextCommentComponent } from './paratext-comment/paratext-comment.component';

import { SearchComponent } from './search/search.component';
import { DragMapComponent } from './drag-map/drag-map.component';
import { NotationsdokumentationModule } from './notationsdokumentation/notationsdokumentation.module';
import { HelpButtonComponent } from './help-button/help-button.component';
import { ContextMenuComponent } from './context-menu/context-menu.component';
import { SharedEditorModule } from './shared-editor.module';
import { SelectionToolsModule } from './selection/selection-tools.module';

import { SubcorporaSelectorComponent } from './sources-overview/subcorpora-selector/subcorpora-selector.component';
import { MeiMappingEditorComponent } from './mei/mei-mapping-editor.component';
import { MeiStructurePanelComponent } from './mei/mei-structure-panel.component';
import { ImportExportComponent } from './import-export/import-export.component';
import { RepositoryImportComponent } from './repository-import/repository-import.component';
import { WorkspaceMergeComponent } from './workspace-merge/workspace-merge.component';
import { ChartBarsComponent } from './search/charts/chart-bars.component';
import { ChartScatterComponent } from './search/charts/chart-scatter.component';
import { MetadataGridComponent } from './metadata-grid/metadata-grid.component';
import { PlaceDateLabComponent } from './place-date/place-date-lab.component';
import { SourcePlaceDateComponent } from './place-date/source-place-date.component';
import { CmImportDialogComponent } from './release/cm-import-dialog.component';
import { RelationsDialogComponent } from './relations/relations-dialog.component';
import { FillColumnDialogComponent } from './metadata-grid/fill-column-dialog.component';
import { ReplaceDialogComponent } from './metadata-grid/replace-dialog.component';
import { SigleDialogComponent } from './source/sigle-dialog.component';

@NgModule({ declarations: [
        AppComponent,
        SourcesOverviewComponent,
        SubcorporaSelectorComponent,
        SourceComponent,
        MarkdownEditorComponent,
        DocumentComponent,
        PdfExportDialogComponent,
        SmartTableComponent,
        CommentComponent,
        FlagPatternsDialogComponent,
        MeiAnnotationDialogComponent,
        MeiAttrPickerComponent,
        MeiRulesPanelComponent,
        MeiWrittenPanelComponent,
        MeiStartPanelComponent,
        MeiSchemaPanelComponent,
        ParatextCommentComponent,
        ComplexCommentComponent,
        SearchComponent,
        SettingsComponent,
        DragMapComponent,
        HelpButtonComponent,
        ContextMenuComponent,
        MeiMappingEditorComponent,
        MeiStructurePanelComponent,
        ImportExportComponent,
        RepositoryImportComponent,
        WorkspaceMergeComponent,
        ChartBarsComponent,
        ChartScatterComponent,
        MetadataGridComponent,
        CmImportDialogComponent,
        RelationsDialogComponent,
        FillColumnDialogComponent,
        ReplaceDialogComponent,
        SigleDialogComponent
    ],
    bootstrap: [AppComponent], imports: [BrowserModule,
        CommonModule,
        RangeSliderComponent,
        PlaceDateLabComponent,
        SourcePlaceDateComponent,
        StatusLineComponent,
        FormsModule,
        NotationsdokumentationModule,
        NgbModule,
        DragDropModule,
        ScrollingModule,
        SharedEditorModule,
        SelectionToolsModule,
        RouterModule.forRoot([
            {
                path: 'sources',
                component: SourcesOverviewComponent,
                canDeactivate: [ConfirmDeactivateGuard],
            }, {
                path: 'source/:id',
                component: SourceComponent,
                canDeactivate: [ConfirmDeactivateGuard],
            }, {
                path: 'source',
                component: SourceComponent,
            }, {
                path: 'document/:source',
                component: DocumentComponent,
            }, {
                path: 'document/:source/:id',
                component: DocumentComponent,
                canDeactivate: [ConfirmDeactivateGuard]
            }, {
                path: 'search',
                component: SearchComponent,
            }, {
                path: 'analysis',
                loadChildren: () => import('./analysis/analysis.module').then(m => m.AnalysisModule),
            }, {
                // The sheet is a view of the Sources page; this address keeps old links and bookmarks working.
                path: 'metadata',
                redirectTo: () => inject(Router).parseUrl('/sources?view=sheet'),
            }, {
                path: 'stats',
                loadChildren: () => import('./stats/stats.module').then(m => m.StatsModule),
            }, {
                path: 'settings',
                component: SettingsComponent,
            }, {
                path: 'import-export',
                component: ImportExportComponent,
            }, {
                path: 'manual',
                loadChildren: () => import('./manual/manual.module').then(m => m.ManualModule)
            }, {
                // No start page: the app opens on the list of sources, its most used view. Unknown addresses go there too.
                path: '**',
                redirectTo: 'sources'
            }
        ], { useHash: true, anchorScrolling: 'enabled' }),
        ServiceWorkerModule.register('ngsw-worker.js', {
          enabled: !isDevMode() && typeof window !== 'undefined' && window.location.protocol !== 'file:',
          registrationStrategy: 'registerWhenStable:30000'
        })
    ], providers: [
      ConfirmDeactivateGuard,
      // Finish "Sign in with GitHub" when GitHub has just sent the person back
      // with ?code=. The address is cleaned synchronously (before the router
      // starts, so it lands on the saved route); the token exchange runs in the
      // background and reports with a toast.
      provideAppInitializer(() => {
        const session = inject(GithubSessionService);
        const statusLine = inject(StatusLineService);
        session.completeLogin().then(outcome => {
          if (!outcome) return;
          if (outcome.error) statusLine.error(outcome.error, 'GitHub sign-in');
          else statusLine.success(`Signed in as ${outcome.login}`, 'GitHub');
        });
      }),
      provideHttpClient(withInterceptorsFromDi()), { provide: ErrorHandler, useClass: GlobalErrorHandler }] })
export class AppModule { }
