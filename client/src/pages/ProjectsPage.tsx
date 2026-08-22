import React, { useEffect, useState } from 'react';
import { motion } from 'framer-motion';
import { Search, ChevronLeft, ChevronRight } from 'lucide-react';
import Layout from '../components/layout/Layout';
import ProjectCard from '../components/common/ProjectCard';
import EmptyState from '../components/common/EmptyState';
import { Input } from '../components/ui/input';
import { Button } from '../components/ui/button';
import { Skeleton } from '../components/ui/skeleton';
import { projectAPI, Project } from '../api/project.api';
import { useToast } from '../components/ui/toast';

const ProjectsPage: React.FC = () => {
    const [projects, setProjects] = useState<Project[]>([]);
    const [searchInput, setSearchInput] = useState('');
    const [searchQuery, setSearchQuery] = useState('');
    const [page, setPage] = useState(1);
    const [pages, setPages] = useState(1);
    const [isLoading, setIsLoading] = useState(true);
    const { showToast } = useToast();

    useEffect(() => {
        const timer = setTimeout(() => {
            setSearchQuery(searchInput);
            setPage(1);
        }, 300);
        return () => clearTimeout(timer);
    }, [searchInput]);

    useEffect(() => {
        const fetchProjects = async () => {
            setIsLoading(true);
            try {
                const result = await projectAPI.getAllProjects({
                    page,
                    limit: 12,
                    search: searchQuery || undefined,
                });
                setProjects(result.data);
                setPages(result.pages);
            } catch {
                showToast('error', 'Failed to load projects');
            } finally {
                setIsLoading(false);
            }
        };

        fetchProjects();
    }, [page, searchQuery]);

    return (
        <Layout>
            <div className="container mx-auto px-4 py-8">
                <motion.div
                    initial={{ opacity: 0, y: 20 }}
                    animate={{ opacity: 1, y: 0 }}
                    transition={{ duration: 0.5 }}
                >
                    <h1 className="text-4xl font-bold mb-2">Browse Projects</h1>
                    <p className="text-muted-foreground mb-8">
                        Discover amazing student projects from our community
                    </p>

                    <div className="mb-8">
                        <div className="relative max-w-md">
                            <Search className="absolute left-3 top-3 h-4 w-4 text-muted-foreground" />
                            <Input
                                type="text"
                                placeholder="Search projects, subjects, or technologies..."
                                value={searchInput}
                                onChange={(e) => setSearchInput(e.target.value)}
                                className="pl-10"
                            />
                        </div>
                    </div>

                    {isLoading ? (
                        <div className="grid md:grid-cols-2 lg:grid-cols-3 gap-6">
                            {[...Array(6)].map((_, i) => (
                                <div key={i} className="space-y-3">
                                    <Skeleton className="h-48 w-full" />
                                    <Skeleton className="h-4 w-3/4" />
                                    <Skeleton className="h-4 w-full" />
                                </div>
                            ))}
                        </div>
                    ) : projects.length > 0 ? (
                        <>
                            <motion.div
                                layout
                                className="grid md:grid-cols-2 lg:grid-cols-3 gap-6"
                            >
                                {projects.map((project, index) => (
                                    <motion.div
                                        key={project._id}
                                        initial={{ opacity: 0, y: 20 }}
                                        animate={{ opacity: 1, y: 0 }}
                                        transition={{ duration: 0.3, delay: index * 0.05 }}
                                        layout
                                    >
                                        <ProjectCard project={project} />
                                    </motion.div>
                                ))}
                            </motion.div>
                            {pages > 1 && (
                                <div className="flex items-center justify-center gap-3 mt-8">
                                    <Button
                                        variant="outline"
                                        size="sm"
                                        disabled={page <= 1}
                                        onClick={() => setPage((p) => Math.max(1, p - 1))}
                                    >
                                        <ChevronLeft className="h-4 w-4 mr-1" /> Previous
                                    </Button>
                                    <span className="text-sm text-muted-foreground">
                                        Page {page} of {pages}
                                    </span>
                                    <Button
                                        variant="outline"
                                        size="sm"
                                        disabled={page >= pages}
                                        onClick={() => setPage((p) => p + 1)}
                                    >
                                        Next <ChevronRight className="h-4 w-4 ml-1" />
                                    </Button>
                                </div>
                            )}
                        </>
                    ) : (
                        <EmptyState
                            title="No projects found"
                            description={
                                searchQuery
                                    ? 'Try adjusting your search query'
                                    : 'No projects have been uploaded yet'
                            }
                        />
                    )}
                </motion.div>
            </div>
        </Layout>
    );
};

export default ProjectsPage;
